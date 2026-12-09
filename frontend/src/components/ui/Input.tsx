'use client';

import React from 'react';

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string | null;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}

export function FormField({
  label,
  htmlFor,
  required = false,
  error,
  hint,
  className = '',
  children,
}: FormFieldProps) {
  return (
    <div className={className}>
      <label
        htmlFor={htmlFor}
        className="mb-1 block text-caption font-medium text-ink-muted"
      >
        {label}
        {required && (
          <span className="ml-0.5 text-status-danger" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p role="alert" className="mt-1 text-caption text-status-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-caption text-ink-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  function InputInner({ hasError = false, className = '', ...rest }, ref) {
    return (
      <input
        ref={ref}
        aria-invalid={hasError || undefined}
        className={`block h-9 w-full rounded-control border bg-surface px-3 text-body text-ink transition-colors placeholder:text-ink-muted disabled:cursor-not-allowed disabled:bg-status-empty-bg disabled:text-ink-muted ${
          hasError
            ? 'border-status-danger'
            : 'border-border-input hover:border-ink-muted'
        } ${className}`.trim()}
        {...rest}
      />
    );
  }
);

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  function TextareaInner({ hasError = false, className = '', ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        aria-invalid={hasError || undefined}
        className={`block w-full rounded-control border bg-surface px-3 py-2 text-body text-ink transition-colors placeholder:text-ink-muted disabled:cursor-not-allowed disabled:bg-status-empty-bg disabled:text-ink-muted ${
          hasError
            ? 'border-status-danger'
            : 'border-border-input hover:border-ink-muted'
        } ${className}`.trim()}
        {...rest}
      />
    );
  }
);
