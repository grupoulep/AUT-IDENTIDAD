interface IconProps {
  className?: string;
}

/**
 * Icono duotono personalizado: Cédula Cara Frontal
 */
export function IdCardFrontIcon({ className = 'w-11 h-11' }: IconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="10" width="40" height="28" rx="6" fill="#EAF2FF" stroke="#0033A0" strokeWidth="2" />
      <path d="M5 16C5 13.2386 7.23858 11 10 11H38C40.7614 11 43 13.2386 43 16V17H5V16Z" fill="#0033A0" />
      <rect x="9" y="21" width="11" height="12" rx="2.5" fill="#FFFFFF" stroke="#5AA9FF" strokeWidth="1.75" />
      <circle cx="14.5" cy="25.2" r="2.2" fill="#0033A0" />
      <path d="M11 31C11.4 29.2 12.8 28.2 14.5 28.2C16.2 28.2 17.6 29.2 18 31" stroke="#0033A0" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="24" y="22" width="14" height="2.4" rx="1.2" fill="#0033A0" />
      <rect x="24" y="26.5" width="10" height="2.2" rx="1.1" fill="#5AA9FF" />
      <rect x="24" y="30.8" width="12" height="2.2" rx="1.1" fill="#93C5FD" />
    </svg>
  );
}

/**
 * Icono duotono personalizado: Cédula Cara Posterior
 */
export function IdCardBackIcon({ className = 'w-11 h-11' }: IconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="10" width="40" height="28" rx="6" fill="#EAF2FF" stroke="#0033A0" strokeWidth="2" />
      <rect x="5" y="15" width="38" height="5" fill="#0033A0" />
      <rect x="9" y="24" width="18" height="2.2" rx="1.1" fill="#5AA9FF" />
      <rect x="9" y="28.5" width="24" height="2.2" rx="1.1" fill="#93C5FD" />
      <rect x="9" y="32.5" width="30" height="1.8" rx="0.9" fill="#0033A0" opacity="0.55" />
      <circle cx="35.5" cy="26.5" r="3.5" fill="#FFFFFF" stroke="#0033A0" strokeWidth="1.75" />
      <path d="M34 26.5L35.1 27.6L37.2 25.4" stroke="#5AA9FF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Icono duotono personalizado: Reconocimiento Facial
 */
export function FaceScanIcon({ className = 'w-11 h-11' }: IconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="6" y="6" width="36" height="36" rx="12" fill="#EAF2FF" />
      <path d="M10 16V12C10 10.8954 10.8954 10 12 10H16" stroke="#0033A0" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M38 16V12C38 10.8954 37.1046 10 36 10H32" stroke="#0033A0" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M10 32V36C10 37.1046 10.8954 38 12 38H16" stroke="#0033A0" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M38 32V36C38 37.1046 37.1046 38 36 38H32" stroke="#0033A0" strokeWidth="2.4" strokeLinecap="round" />
      <ellipse cx="24" cy="23.5" rx="8.5" ry="10" fill="#FFFFFF" stroke="#5AA9FF" strokeWidth="2" />
      <circle cx="20.8" cy="22" r="1.4" fill="#0033A0" />
      <circle cx="27.2" cy="22" r="1.4" fill="#0033A0" />
      <path d="M21 27.2C21.8 28.4 22.8 29 24 29C25.2 29 26.2 28.4 27 27.2" stroke="#0033A0" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Emblema geométrico de seguridad para cabecera de bienvenida
 */
export function IdentityHeroEmblem({ className = 'w-12 h-12' }: IconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="4" width="48" height="48" rx="16" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
      <path
        d="M28 13L40 18V27.2C40 34.8 34.9 41.3 28 43.5C21.1 41.3 16 34.8 16 27.2V18L28 13Z"
        fill="#FFFFFF"
      />
      <path
        d="M28 16.5L36.8 20.2V27C36.8 32.8 33 37.8 28 39.7C23 37.8 19.2 32.8 19.2 27V20.2L28 16.5Z"
        fill="#EAF2FF"
      />
      <path
        d="M23.5 27.8L26.6 30.9L33 24.4"
        stroke="#0033A0"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Emblema animado de confirmación exitosa
 */
export function SuccessCheckEmblem({ className = 'w-18 h-18' }: IconProps) {
  return (
    <svg
      viewBox="0 0 72 72"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <circle cx="36" cy="36" r="34" fill="#EAF2FF" />
      <circle cx="36" cy="36" r="25" fill="#0033A0" />
      <path
        d="M26 36.8L32.8 43.5L46.5 29.5"
        stroke="#FFFFFF"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
