import * as React from 'react';
import { cn } from '../../lib/utils';
import { ChevronDown, LucideIcon } from '../icons/lucide';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  asChild?: boolean;
  variant?: string;
  shape?: string;
  appearance?: string;
  mode?: string;
  size?: string;
  autoHeight?: boolean;
  underlined?: string;
  underline?: string;
  placeholder?: boolean;
}

function Button({
  asChild = false,
  children,
  className,
  selected,
  variant,
  shape,
  appearance,
  mode,
  size,
  autoHeight,
  underlined,
  underline,
  placeholder = false,
  ...props
}: ButtonProps) {
  const defaultProps = {
    'data-slot': 'button',
    className: cn('cursor-pointer group whitespace-nowrap inline-flex items-center justify-center text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-60', className),
    ...(selected && { 'data-state': 'open' as const }),
  };

  return <button {...defaultProps} {...props}>{children}</button>;
}

interface ButtonArrowProps extends React.SVGProps<SVGSVGElement> {
  icon?: LucideIcon;
}

function ButtonArrow({ icon: Icon = ChevronDown, className, ...props }: ButtonArrowProps) {
  return <Icon data-slot="button-arrow" className={cn('ms-auto -me-1', className)} {...props} />;
}

export { Button, ButtonArrow };
