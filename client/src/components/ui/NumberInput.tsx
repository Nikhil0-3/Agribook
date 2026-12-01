import React from 'react';
import { Input, type InputProps } from './Input';
import { cn } from '../../lib/cn';

export interface NumberInputProps extends Omit<InputProps, 'type'> {
  min?: number;
  max?: number;
  step?: number | string;
}

export const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  function NumberInput({ className, inputMode = 'decimal', ...rest }, ref) {
    return (
      <Input
        ref={ref}
        type="number"
        inputMode={inputMode}
        className={cn('tabular-nums text-right', className)}
        {...rest}
      />
    );
  }
);
