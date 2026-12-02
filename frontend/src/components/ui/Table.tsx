'use client';

import React from 'react';

export function TableSurface({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`overflow-hidden rounded-surface border border-border-base bg-surface ${className}`.trim()}
    >
      {children}
    </div>
  );
}

export function TableScroll({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`overflow-x-auto ${className}`.trim()}>{children}</div>;
}

export function Table({
  children,
  className = '',
  ...rest
}: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <table
      className={`w-full border-collapse text-left text-body ${className}`.trim()}
      {...rest}
    >
      {children}
    </table>
  );
}

export function TableHead({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <thead className={`border-b border-border-base bg-surface ${className}`.trim()}>
      {children}
    </thead>
  );
}

export function TableHeaderCell({
  align = 'left',
  className = '',
  children,
  ...rest
}: React.ThHTMLAttributes<HTMLTableCellElement> & {
  align?: 'left' | 'right' | 'center';
}) {
  const alignClass =
    align === 'right'
      ? 'text-right'
      : align === 'center'
        ? 'text-center'
        : 'text-left';

  return (
    <th
      className={`h-9 whitespace-nowrap px-4 py-2 text-caption font-medium text-ink-muted ${alignClass} ${className}`.trim()}
      {...rest}
    >
      {children}
    </th>
  );
}

export function TableBody({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <tbody className={className}>{children}</tbody>;
}

export function TableRow({
  children,
  className = '',
  ...rest
}: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={`border-b border-border-base transition-colors last:border-b-0 hover:bg-page ${className}`.trim()}
      {...rest}
    >
      {children}
    </tr>
  );
}

export function TableCell({
  align = 'left',
  numeric = false,
  nowrap = false,
  className = '',
  children,
  ...rest
}: React.TdHTMLAttributes<HTMLTableCellElement> & {
  align?: 'left' | 'right' | 'center';
  numeric?: boolean;
  nowrap?: boolean;
}) {
  const alignClass =
    align === 'right'
      ? 'text-right'
      : align === 'center'
        ? 'text-center'
        : 'text-left';

  return (
    <td
      className={`min-h-[48px] px-4 py-2.5 align-middle text-body text-ink ${alignClass} ${
        numeric ? 'tabular-nums' : ''
      } ${nowrap ? 'whitespace-nowrap' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </td>
  );
}
