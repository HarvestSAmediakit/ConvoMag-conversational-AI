/**
 * Minimal Audio Processor Worklet with VAD and Resampling
 * Converts Float32 PCM (48kHz/any) to Int16 PCM (16kHz) for Live API
 */
class AudioProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.silenceThreshold = 0.005;
    this.consecutiveSilenceChunks = 0;
    this.maxSilenceChunks = 5;
    
    this.inputSampleRate = options.processorOptions.inputSampleRate || 48000;
    this.targetSampleRate = 16000;
    this.resampleRatio = this.inputSampleRate / this.targetSampleRate;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const channelData = input[0];
    
    // 1. Resample to 16kHz
    const resampledData = new Float32Array(Math.floor(channelData.length / this.resampleRatio));
    for (let i = 0; i < resampledData.length; i++) {
        // Simple linear interpolation
        const sourceIndex = i * this.resampleRatio;
        const index0 = Math.floor(sourceIndex);
        const index1 = Math.min(index0 + 1, channelData.length - 1);
        const fraction = sourceIndex - index0;
        resampledData[i] = channelData[index0] * (1 - fraction) + channelData[index1] * fraction;
    }

    // 2. VAD logic on resampled data
    let sumSquares = 0;
    for (let i = 0; i < resampledData.length; i++) {
        sumSquares += resampledData[i] * resampledData[i];
    }
    const rms = Math.sqrt(sumSquares / resampledData.length);
    
    let isVoiceActive = rms > this.silenceThreshold;
    
    if (isVoiceActive) {
      this.consecutiveSilenceChunks = 0;
    } else {
      this.consecutiveSilenceChunks++;
    }

    if (isVoiceActive || this.consecutiveSilenceChunks < this.maxSilenceChunks) {
      const int16Buffer = new Int16Array(resampledData.length);
      for (let i = 0; i < resampledData.length; i++) {
          const s = Math.max(-1, Math.min(1, resampledData[i]));
          int16Buffer[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      this.port.postMessage(int16Buffer.buffer, [int16Buffer.buffer]);
    }

    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);
