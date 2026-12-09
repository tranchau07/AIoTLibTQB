'use client';

import React from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  function SelectInner({ hasError = false, className = '', children, ...rest }, ref) {
    return (
      <div className={`relative ${className}`.trim()}>
        <select
          ref={ref}
          aria-invalid={hasError || undefined}
          className={`block h-9 w-full appearance-none rounded-control border bg-surface pl-3 pr-8 text-body text-ink transition-colors disabled:cursor-not-allowed disabled:bg-status-empty-bg disabled:text-ink-muted ${
            hasError
              ? 'border-status-danger'
              : 'border-border-input hover:border-ink-muted'
          }`}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown
          size={16}
          strokeWidth={1.5}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
          aria-hidden="true"
        />
      </div>
    );
  }
);
