'use client';

import React from 'react';
import Link, { type LinkProps } from 'next/link';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'text'
  | 'danger'
  | 'dangerSolid';

export type ButtonSize = 'md' | 'sm';

const BASE_CLASSES =
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-control px-3 text-body font-medium transition-colors disabled:pointer-events-none disabled:opacity-50';

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'h-9',
  sm: 'h-8',
};

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover',
  secondary: 'border border-border-input bg-surface text-ink hover:bg-page',
  text: 'bg-transparent text-primary hover:bg-primary-soft',
  danger: 'bg-transparent text-status-danger hover:bg-status-danger-bg',
  dangerSolid: 'bg-status-danger text-white hover:opacity-90',
};

export function getButtonClasses(
  variant: ButtonVariant = 'secondary',
  size: ButtonSize = 'md',
  className = ''
): string {
  return `${BASE_CLASSES} ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}`.trim();
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function ButtonInner(
    { variant = 'secondary', size = 'md', type = 'button', className = '', children, ...rest },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={getButtonClasses(variant, size, className)}
        {...rest}
      >
        {children}
      </button>
    );
  }
);

export interface ButtonLinkProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  title?: string;
  children: React.ReactNode;
}

export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link className={getButtonClasses(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}
