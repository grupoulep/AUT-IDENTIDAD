interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'w-20 h-8',
  md: 'w-24 h-10',
  lg: 'w-32 h-14',
};

export function BrandLogo({ size = 'md', className = '' }: BrandLogoProps) {
  return (
    <div
      className={`relative overflow-hidden bg-white shrink-0 flex items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src={`${import.meta.env.BASE_URL}assets/aistudio/FUN_FONDO_BLANCO_56fb40e1.png`}
        alt="Fundación ULEP"
        className="w-full h-full object-cover object-center select-none pointer-events-none"
      />
    </div>
  );
}
