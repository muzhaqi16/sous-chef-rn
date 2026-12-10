import type { ReactNode } from 'react';
import React from 'react';
import { logger } from '#utils/environment';
import ErrorBoundary from './ErrorBoundary';
import { Telemetry } from '#services/telemetry';

/**
 * Screen-level error boundaries for critical operations
 * Prevents full app reset on mutation failures, enables graceful recovery.
 * `ErrorBoundary` records the error, naming its `context`; recording it again
 * here would count one catch twice.
 */

export const RecipeDetailErrorBoundary: React.FC<{ children: ReactNode }> = ({
  children,
}) => (
  <ErrorBoundary
    context="RecipeDetail"
    onError={error => {
      logger.error('RecipeDetail error:', error);
      Telemetry.increment('recipe_detail_errors_total', 1);
    }}
  >
    {children}
  </ErrorBoundary>
);

export const ShoppingListErrorBoundary: React.FC<{ children: ReactNode }> = ({
  children,
}) => (
  <ErrorBoundary
    context="ShoppingList"
    onError={error => {
      logger.error('ShoppingList error:', error);
      Telemetry.increment('shopping_list_errors_total', 1);
    }}
  >
    {children}
  </ErrorBoundary>
);

export const PantryErrorBoundary: React.FC<{ children: ReactNode }> = ({
  children,
}) => (
  <ErrorBoundary
    context="Pantry"
    onError={error => {
      logger.error('Pantry error:', error);
      Telemetry.increment('pantry_errors_total', 1);
    }}
  >
    {children}
  </ErrorBoundary>
);

export const OnboardingErrorBoundary: React.FC<{ children: ReactNode }> = ({
  children,
}) => (
  <ErrorBoundary
    context="Onboarding"
    onError={error => {
      logger.error('Onboarding error:', error);
      Telemetry.increment('onboarding_errors_total', 1);
    }}
  >
    {children}
  </ErrorBoundary>
);
