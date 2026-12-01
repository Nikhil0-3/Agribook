import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface StepItem {
  id: string;
  label: string;
}

export interface StepperProps {
  steps: readonly StepItem[];
  currentStep: number;
  onStepClick?: (index: number) => void;
  className?: string;
}

export function Stepper({ steps, currentStep, onStepClick, className }: StepperProps) {
  return (
    <nav aria-label="Progress" className={cn('w-full', className)}>
      <ol className="flex items-center justify-between gap-2">
        {steps.map((step, index) => {
          const completed = index < currentStep;
          const active = index === currentStep;
          return (
            <li key={step.id} className="flex-1 flex items-center gap-2 min-w-0">
              <button
                type="button"
                disabled={!onStepClick}
                onClick={onStepClick ? () => onStepClick(index) : undefined}
                className={cn(
                  'min-h-[44px] flex items-center gap-2 text-left rounded px-1.5 transition-colors',
                  onStepClick
                    ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600'
                    : 'cursor-default'
                )}
              >
                <span
                  className={cn(
                    'w-7 h-7 rounded-chip flex items-center justify-center text-xs font-semibold shrink-0 border tabular-nums',
                    completed && 'bg-brand-700 border-brand-700 text-surface',
                    active && 'bg-brand-50 border-brand-700 text-brand-800',
                    !completed && !active && 'bg-sand-100 border-sand-200 text-ink-500'
                  )}
                >
                  {completed ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : index + 1}
                </span>
                <span
                  className={cn(
                    'text-sm truncate',
                    active ? 'font-semibold text-ink-900' : 'text-ink-500'
                  )}
                >
                  {step.label}
                </span>
              </button>
              {index < steps.length - 1 ? (
                <div className="hidden sm:block flex-1 h-px bg-sand-200" aria-hidden="true" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
