import React from 'react';

interface ConvoMagLogoProps {
  /** Size of the logo icon or full layout height (in pixels or tailwind classes) */
  className?: string;
  /** Whether to show only the icon, or the full wordmark text as well */
  iconOnly?: boolean;
  /** Custom sizing for the icon (default: 40) */
  size?: number;
  /** Custom color for the "ConvoMag" text (default: is white text/dark background optimized or slate) */
  textColor?: 'dark' | 'light';
  /** Show the default slogan below the wordmark if requested and not iconOnly */
  showSlogan?: boolean;
}

export default function ConvoMagLogo({
  className = '',
  iconOnly = false,
  size = 40,
  textColor = 'light',
  showSlogan = false
}: ConvoMagLogoProps) {
  // SVG gradients are isolated by unique IDs
  const cGradId = `c-grad-react-${size}`;
  const aiGradId = `ai-text-grad-react-${size}`;

  const textFill = textColor === 'light' ? '#FFFFFF' : '#0D0E14';

  const iconElement = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 500 500"
      className="shrink-0"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        {/* Circle Gradient */}
        <linearGradient id={cGradId} x1="10%" y1="10%" x2="90%" y2="90%">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="50%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#D946EF" />
        </linearGradient>
      </defs>

      {/* The outer rounded "C" shape */}
      {/* Center (250, 250), radius 160. Gap on the right side. */}
      <path
        d="M 380,160 A 160,160 0 1,0 380,340"
        fill="none"
        stroke={`url(#${cGradId})`}
        strokeWidth="100"
        strokeLinecap="round"
      />

      {/* White core speech bubble inside the "C" */}
      <path
        d="M 250,180 
           C 300,180 340,210 340,248 
           C 340,286 300,316 250,316 
           C 235,316 220,313 208,307 
           C 184,317 158,321 140,324 
           C 158,308 171,288 175,273 
           C 164,264 160,256 160,248 
           C 160,210 200,180 250,180 Z"
        fill="#FFFFFF"
      />

      {/* Three horizontal conversation dots */}
      <circle cx="210" cy="248" r="12" fill="#2563EB" />
      <circle cx="250" cy="248" r="12" fill="#8B5CF6" />
      <circle cx="290" cy="248" r="12" fill="#D946EF" />

      {/* Elegant four-pointed sparkle */}
      <path
        d="M 425,210 
           C 425,230 432,246 452,246 
           C 432,246 425,262 425,282 
           C 425,262 418,246 398,246 
           C 418,246 425,230 425,210 Z"
        fill="#D946EF"
      />
    </svg>
  );

  if (iconOnly) {
    return <div className={`inline-flex items-center justify-center ${className}`}>{iconElement}</div>;
  }

  return (
    <div className={`inline-flex flex-col items-start gap-1 select-none ${className}`}>
      <div className="inline-flex items-center gap-3">
        {iconElement}
        <svg
          width={size * 3.4}
          height={size}
          viewBox="0 0 340 100"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="shrink-0"
        >
          <defs>
            <linearGradient id={aiGradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#8B5CF6" />
              <stop offset="100%" stopColor="#D946EF" />
            </linearGradient>
          </defs>
          <text
            x="10"
            y="68"
            fontSize="48"
            fontWeight="800"
            fontFamily="-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, sans-serif"
            letterSpacing="-0.02em"
          >
            <tspan fill={textFill}>ConvoMag</tspan>{' '}
            <tspan fill={`url(#${aiGradId})`} fontWeight="900" fontStyle="normal">
              AI
            </tspan>
          </text>
        </svg>
      </div>

      {showSlogan && (
        <span 
          style={{ paddingLeft: `${size + 12}px` }}
          className="text-xs font-semibold tracking-wide text-indigo-400 mt-1"
        >
          Don't just Read Magazines, Talk to them
        </span>
      )}
    </div>
  );
}
