import React from 'react';
import type { CarBrandId, CrewFlagId } from '../types/studio';

export const CAR_BRAND_OPTIONS: Array<{ id: CarBrandId; label: string }> = [
  { id: 'fiat', label: 'Fiat' },
  { id: 'peugeot', label: 'Peugeot' },
  { id: 'volkswagen', label: 'Volkswagen' },
  { id: 'hyundai', label: 'Hyundai' },
  { id: 'renault', label: 'Renault' },
  { id: 'ford', label: 'Ford' },
  { id: 'mitsubishi', label: 'Mitsubishi' },
  { id: 'subaru', label: 'Subaru' },
  { id: 'toyota', label: 'Toyota' },
  { id: 'citroen', label: 'Citroën' },
  { id: 'none', label: 'Sem Logo' },
];

export const SteeringWheelSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" stroke="#F4F4F5" strokeWidth="2.2" />
    <path d="M9 3.1A9.5 9.5 0 0 1 15 3.1" stroke="#DC2626" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M4.2 12H19.8M12 12V20.5" stroke="#D4D4D8" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="12" r="2.6" fill="#DC2626" />
  </svg>
);

export const StopwatchSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <path d="M10 2.5H14M12 2.5V5.5M18.2 6.8L19.8 5.2" stroke="#F4F4F5" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="13.5" r="7.5" stroke="#F4F4F5" strokeWidth="2" />
    <path d="M12 13.5L15.6 9.8" stroke="#FACC15" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="12" cy="13.5" r="1.4" fill="#FFFFFF" />
  </svg>
);

export const FlagSvg: React.FC<{ flag: CrewFlagId; className?: string }> = ({
  flag,
  className = 'w-6 h-4',
}) => {
  if (!flag || flag === 'none') return null;

  return (
    <svg
      viewBox="0 0 36 24"
      className={`${className} rounded-[3px] border border-white/35 shrink-0`}
      aria-hidden="true"
    >
      {flag === 'rs' && (
        <>
          <rect width="36" height="24" fill="#DC2626" />
          <polygon points="0,0 24,0 0,20" fill="#00923F" />
          <polygon points="36,24 12,24 36,4" fill="#FACC15" />
          <ellipse cx="18" cy="12" rx="2.7" ry="4" fill="#FFFFFF" stroke="#18181B" strokeWidth="0.35" />
          <polygon points="18,9.4 19.8,11.6 18,14.5 16.2,11.6" fill="#00923F" />
          <circle cx="18" cy="11.8" r="0.85" fill="#FACC15" />
        </>
      )}
      {flag === 'br' && (
        <>
          <rect width="36" height="24" fill="#009C3B" />
          <polygon points="18,2.5 33,12 18,21.5 3,12" fill="#FFDF00" />
          <circle cx="18" cy="12" r="5" fill="#002776" />
          <rect x="13.2" y="11.3" width="9.6" height="1.4" rx="0.7" fill="#FFFFFF" />
        </>
      )}
      {flag === 'ar' && (
        <>
          <rect width="36" height="8" y="0" fill="#74ACDF" />
          <rect width="36" height="8" y="8" fill="#FFFFFF" />
          <rect width="36" height="8" y="16" fill="#74ACDF" />
          <circle cx="18" cy="12" r="3" fill="#F6B40E" />
        </>
      )}
      {flag === 'uy' && (
        <>
          <rect width="36" height="24" fill="#FFFFFF" />
          <rect y="2.7" width="36" height="2.6" fill="#0038A8" />
          <rect y="8" width="36" height="2.6" fill="#0038A8" />
          <rect y="13.3" width="36" height="2.6" fill="#0038A8" />
          <rect y="18.6" width="36" height="2.6" fill="#0038A8" />
          <rect width="16" height="13.5" fill="#FFFFFF" />
          <circle cx="8" cy="6.8" r="3.2" fill="#FCD116" />
        </>
      )}
      {flag === 'py' && (
        <>
          <rect width="36" height="8" y="0" fill="#D52B1E" />
          <rect width="36" height="8" y="8" fill="#FFFFFF" />
          <rect width="36" height="8" y="16" fill="#0038A8" />
          <circle cx="18" cy="12" r="2.6" fill="#FACC15" />
        </>
      )}
      {flag === 'cl' && (
        <>
          <rect width="36" height="12" y="0" fill="#FFFFFF" />
          <rect width="36" height="12" y="12" fill="#D52B1E" />
          <rect width="14" height="12" x="0" y="0" fill="#0039A6" />
          <polygon points="7,3 7.9,5.6 10.6,5.6 8.4,7.2 9.2,9.8 7,8.2 4.8,9.8 5.6,7.2 3.4,5.6 6.1,5.6" fill="#FFFFFF" />
        </>
      )}
      {flag === 'pt' && (
        <>
          <rect width="14.4" height="24" x="0" fill="#006600" />
          <rect width="21.6" height="24" x="14.4" fill="#FF0000" />
          <circle cx="14.4" cy="12" r="4.2" fill="#FFCC00" />
          <rect x="12.6" y="10" width="3.6" height="4" rx="1" fill="#FFFFFF" stroke="#003399" strokeWidth="0.7" />
        </>
      )}
      {flag === 'it' && (
        <>
          <rect width="12" height="24" x="0" fill="#009246" />
          <rect width="12" height="24" x="12" fill="#FFFFFF" />
          <rect width="12" height="24" x="24" fill="#CE2B37" />
        </>
      )}
    </svg>
  );
};

export const CarBrandSvg: React.FC<{ brand: CarBrandId; className?: string }> = ({
  brand,
  className = 'w-5 h-5',
}) => {
  if (!brand || brand === 'none') return null;

  return (
    <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
      {brand === 'fiat' && (
        <>
          <circle cx="16" cy="16" r="14" fill="#B91C1C" stroke="#E4E4E7" strokeWidth="2.2" />
          <path d="M8.5 11H14V13.2H11V15H13.5V17H11V21H8.5V11Z" fill="#FFFFFF" />
          <path d="M15.2 11H17.6V21H15.2V11Z" fill="#FFFFFF" />
          <path d="M18.8 11H24.2V13.3H22.7V21H20.3V13.3H18.8V11Z" fill="#FFFFFF" />
        </>
      )}
      {brand === 'peugeot' && (
        <>
          <path d="M6 4H26V17.5C26 24 16 29 16 29C16 29 6 24 6 17.5V4Z" fill="#18181B" stroke="#E4E4E7" strokeWidth="2" />
          <path d="M12 22L13.5 15L11 12.5L14.5 9L19 9.5L21 12L18 14L19.5 18L17 22H12Z" fill="#F4F4F5" />
          <circle cx="15.8" cy="11.2" r="1.1" fill="#18181B" />
        </>
      )}
      {brand === 'volkswagen' && (
        <>
          <circle cx="16" cy="16" r="13.5" fill="#0F172A" stroke="#E4E4E7" strokeWidth="2.2" />
          <path d="M9.5 8L16 21L22.5 8M11.5 23.5L16 14.5L20.5 23.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      )}
      {brand === 'hyundai' && (
        <>
          <ellipse cx="16" cy="16" rx="14" ry="9.5" fill="#0F172A" stroke="#E4E4E7" strokeWidth="2.1" />
          <path d="M9.5 21L12.5 11M19.5 21L22.5 11M11 16.5C14.5 14 18 18 21 15.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" fill="none" />
        </>
      )}
      {brand === 'renault' && (
        <>
          <polygon points="16,3 26,16 16,29 6,16" fill="none" stroke="#FACC15" strokeWidth="2.6" strokeLinejoin="round" />
          <polygon points="16,8.5 21.5,16 16,23.5 10.5,16" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" />
        </>
      )}
      {brand === 'ford' && (
        <>
          <ellipse cx="16" cy="16" rx="14.2" ry="9.2" fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="2" />
          <text x="16" y="19.5" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="900" fontStyle="italic" fontFamily="serif">
            Ford
          </text>
        </>
      )}
      {brand === 'mitsubishi' && (
        <>
          <polygon points="16,3 20.2,10.5 16,18 11.8,10.5" fill="#DC2626" />
          <polygon points="16,18 24.5,18 28.5,25.5 20,25.5" fill="#DC2626" />
          <polygon points="16,18 7.5,18 3.5,25.5 12,25.5" fill="#DC2626" />
        </>
      )}
      {brand === 'subaru' && (
        <>
          <ellipse cx="16" cy="16" rx="14" ry="9.5" fill="#1E3A8A" stroke="#E4E4E7" strokeWidth="2" />
          <polygon points="10.5,10 11.7,13.6 15.2,14.8 11.7,16 10.5,19.6 9.3,16 5.8,14.8 9.3,13.6" fill="#FACC15" />
          <circle cx="19" cy="12" r="1.4" fill="#FACC15" />
          <circle cx="23" cy="14" r="1.2" fill="#FACC15" />
          <circle cx="19" cy="17.5" r="1.3" fill="#FACC15" />
          <circle cx="24" cy="18.5" r="1.1" fill="#FACC15" />
        </>
      )}
      {brand === 'toyota' && (
        <>
          <ellipse cx="16" cy="16" rx="14" ry="9.5" fill="none" stroke="#E4E4E7" strokeWidth="2" />
          <ellipse cx="16" cy="16" rx="4.2" ry="9" fill="none" stroke="#DC2626" strokeWidth="2" />
          <ellipse cx="16" cy="12.5" rx="9" ry="3.2" fill="none" stroke="#E4E4E7" strokeWidth="1.8" />
        </>
      )}
      {brand === 'citroen' && (
        <>
          <path d="M6.5 15L16 6.5L25.5 15" fill="none" stroke="#DC2626" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6.5 23.5L16 15L25.5 23.5" fill="none" stroke="#F4F4F5" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
};
