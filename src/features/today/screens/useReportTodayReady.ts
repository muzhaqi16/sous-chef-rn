import { useEffect } from 'react';
import {
  interruptTodayClock,
  markTodayReady,
} from '#services/telemetry/todayReady';
import { useIsApiUnavailable } from '#store/useAppStore';

/**
 * Ends the wait a sign-in or launch started (`startTodayClock`): timed once
 * Today holds its data, counted as interrupted if the API goes away first.
 */
export function useReportTodayReady(held: boolean) {
  const apiUnavailable = useIsApiUnavailable();
  useEffect(() => {
    if (held) markTodayReady();
    else if (apiUnavailable) interruptTodayClock();
  }, [held, apiUnavailable]);
}
