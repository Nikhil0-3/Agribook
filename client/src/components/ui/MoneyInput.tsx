import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatIndianInput, fromPaise, toPaise } from '../../lib/money';
import { cn } from '../../lib/cn';
import { Input, type InputProps } from './Input';

export interface MoneyInputProps
  extends Omit<InputProps, 'type' | 'value' | 'onChange' | 'prefix'> {
  valuePaise: number | null;
  onChangePaise: (paise: number | null) => void;
}

export function MoneyInput({
  valuePaise,
  onChangePaise,
  onBlur,
  onFocus,
  className,
  placeholder = '0',
  ...rest
}: MoneyInputProps) {
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);
  const [rawText, setRawText] = useState(() => formatIndianInput(valuePaise));

  useEffect(() => {
    if (!focused) {
      setRawText(formatIndianInput(valuePaise));
    }
  }, [valuePaise, focused]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(true);
    setRawText(valuePaise !== null && valuePaise !== 0 ? String(fromPaise(valuePaise)) : '');
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(false);
    setRawText(formatIndianInput(valuePaise));
    onBlur?.(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val === '') {
      setRawText('');
      onChangePaise(null);
      return;
    }
    const sanitized = val.replace(/[^0-9.]/g, '');
    setRawText(sanitized);
    onChangePaise(toPaise(sanitized));
  };

  return (
    <Input
      type="text"
      inputMode="decimal"
      prefix={t('ui.rupeePrefix')}
      value={rawText}
      placeholder={placeholder}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onChange={handleChange}
      className={cn('tabular-nums text-right font-medium', className)}
      {...rest}
    />
  );
}
