import { format, isValid } from 'date-fns';

/**
 * Standardized Date Formatter for Indian Date Format (DD/MM/YYYY)
 * Handles JavaScript Dates, Firestore Timestamps, ISO Strings, and Numbers (millis/seconds)
 */
export function formatDateIndian(dateValue: any, includeTime: boolean = false): string {
  if (!dateValue) return 'N/A';

  let dateObj: Date;

  if (dateValue instanceof Date) {
    dateObj = dateValue;
  } else if (typeof dateValue.toDate === 'function') {
    // Firestore Timestamp
    dateObj = dateValue.toDate();
  } else if (typeof dateValue.toMillis === 'function') {
    dateObj = new Date(dateValue.toMillis());
  } else if (typeof dateValue === 'string') {
    dateObj = new Date(dateValue);
  } else if (typeof dateValue === 'number') {
    // If it's a small number, it's likely seconds instead of milliseconds
    if (dateValue < 10000000000) {
      dateObj = new Date(dateValue * 1000);
    } else {
      dateObj = new Date(dateValue);
    }
  } else if (dateValue.seconds !== undefined) {
    // Plain object resembling Firestore Timestamp
    dateObj = new Date(dateValue.seconds * 1000);
  } else {
    return 'N/A';
  }

  if (!isValid(dateObj)) {
    return 'N/A';
  }

  const formatStr = includeTime ? 'dd/MM/yyyy HH:mm' : 'dd/MM/yyyy';
  return format(dateObj, formatStr);
}
