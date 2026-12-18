interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-9 w-28',
  md: 'h-11 w-36',
  lg: 'h-16 w-52',
};

export function BrandLogo({ size = 'md', className = '' }: BrandLogoProps) {
  return (
    <div
      className={`relative overflow-hidden bg-white rounded-md shrink-0 flex items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src="/assets/aistudio/FUN_FONDO_BLANCO_56fb40e1.png"
        alt="Fundación ULEP"
        className="w-full h-full object-cover object-center scale-[1.08] select-none pointer-events-none"
      />
    </div>
  );
}
