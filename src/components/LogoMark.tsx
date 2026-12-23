interface LogoMarkProps {
  className?: string;
}

export const CUSTOM_LOGO_URL = '/assets/aistudio/pixil-frame-0_a0753923.png';

export function LogoMark({ className = 'w-7 h-7' }: LogoMarkProps) {
  return (
    <div
      className={`overflow-hidden rounded-lg bg-black border border-orange-500/70 flex items-center justify-center shrink-0 ${className}`}
    >
      <img
        src={CUSTOM_LOGO_URL}
        alt="VannaTechnically.ai logo"
        referrerPolicy="no-referrer"
        className="w-full h-full object-contain [image-rendering:pixelated]"
      />
    </div>
  );
}
