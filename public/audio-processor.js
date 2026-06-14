/**
 * Minimal Audio Processor Worklet with VAD
 * Converts Float32 PCM (Browser) to Int16 PCM (Live API)
 */
class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.silenceThreshold = 0.005; // Adjustable threshold for noise gate/VAD
    this.consecutiveSilenceChunks = 0;
    this.maxSilenceChunks = 5; // Send a few trailing silent chunks to avoid abrupt cutoffs
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const channelData = input[0];
    
    // Calculate RMS energy of the current chunk
    let sumSquares = 0;
    for (let i = 0; i < channelData.length; i++) {
        sumSquares += channelData[i] * channelData[i];
    }
    const rms = Math.sqrt(sumSquares / channelData.length);
    
    // Voice Activity Detection logic
    let isVoiceActive = rms > this.silenceThreshold;
    
    if (isVoiceActive) {
      this.consecutiveSilenceChunks = 0;
    } else {
      this.consecutiveSilenceChunks++;
    }

    // Only transmit if voice is active or within the trailing silence window
    if (isVoiceActive || this.consecutiveSilenceChunks < this.maxSilenceChunks) {
      const int16Buffer = new Int16Array(channelData.length);
      
      for (let i = 0; i < channelData.length; i++) {
          // Clamp and scale to Int16
          const s = Math.max(-1, Math.min(1, channelData[i]));
          int16Buffer[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      
      // Send to main thread
      this.port.postMessage(int16Buffer.buffer, [int16Buffer.buffer]);
    }

    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);
