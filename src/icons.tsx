import type { ReactNode } from "react";

function Icon({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const BackIcon = () => <Icon><path d="M19 12H5M11 18l-6-6 6-6" /></Icon>;
export const PrevIcon = () => <Icon><path d="M15 18l-6-6 6-6" /></Icon>;
export const NextIcon = () => <Icon><path d="M9 18l6-6-6-6" /></Icon>;
export const PlusIcon = () => <Icon><path d="M12 5v14M5 12h14" /></Icon>;
export const MinusIcon = () => <Icon><path d="M5 12h14" /></Icon>;
export const CloseIcon = () => <Icon size={16}><path d="M18 6L6 18M6 6l12 12" /></Icon>;
export const TrashIcon = () => <Icon size={16}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Icon>;
export const BookIcon = ({ size = 18 }: { size?: number }) => (
  <Icon size={size}><path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2V5z" /><path d="M4 19a2 2 0 012-2h13" /></Icon>
);
