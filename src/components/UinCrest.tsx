interface UinCrestProps {
  className?: string;
  variant?: 'light' | 'dark';
  logoDataUrl?: string;
}

export function UinCrest({ className = 'w-10 h-10', variant = 'light', logoDataUrl }: UinCrestProps) {
  if (logoDataUrl) {
    return (
      <img
        src={logoDataUrl}
        alt="Logo Universitas Islam Negeri Siber Syekh Nurjati Cirebon"
        className={`${className} object-contain rounded-lg`}
        referrerPolicy="no-referrer"
      />
    );
  }

  const strokePrimary = variant === 'light' ? '#FFFFFF' : '#0B1F3A';
  const strokeAccent = variant === 'light' ? '#7DD3FC' : '#0EA5E9';
  const fillBg = variant === 'light' ? 'rgba(255,255,255,0.08)' : '#F0F9FF';

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Logo UIN Siber Syekh Nurjati Cirebon"
    >
      {/* Octagonal Islamic Geometric Frame */}
      <rect
        x="11"
        y="11"
        width="42"
        height="42"
        rx="4"
        fill={fillBg}
        stroke={strokePrimary}
        strokeWidth="2.2"
      />
      <rect
        x="11"
        y="11"
        width="42"
        height="42"
        rx="4"
        transform="rotate(45 32 32)"
        stroke={strokeAccent}
        strokeWidth="1.8"
      />
      {/* Open Book / Archive Symbol */}
      <path
        d="M20 26.5C20 25.1 21.1 24 22.5 24H30.5C31.3 24 32 24.7 32 25.5V41C32 40.2 31.3 39.5 30.5 39.5H22.5C21.1 39.5 20 38.4 20 37V26.5Z"
        stroke={strokePrimary}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M44 26.5C44 25.1 42.9 24 41.5 24H33.5C32.7 24 32 24.7 32 25.5V41C32 40.2 32.7 39.5 33.5 39.5H41.5C42.9 39.5 44 38.4 44 37V26.5Z"
        stroke={strokePrimary}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Cyber Digital Nodes */}
      <circle cx="32" cy="18.5" r="2.2" fill={strokeAccent} />
      <path d="M25 30H29M25 34H29M35 30H39M35 34H39" stroke={strokeAccent} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
