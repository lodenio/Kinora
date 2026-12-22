interface ParsedPartialDate {
  year: number;
  month?: number;
  day?: number;
}

function parsePartialDate(dateStr?: string): ParsedPartialDate | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const match = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(trimmed);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = match[2] ? parseInt(match[2], 10) : undefined;
  const day = match[3] ? parseInt(match[3], 10) : undefined;

  if (Number.isNaN(year)) return null;
  if (month !== undefined && (month < 1 || month > 12)) return null;
  if (day !== undefined && (day < 1 || day > 31)) return null;

  return { year, month, day };
}

function computeAgeBetween(birth: ParsedPartialDate, end: ParsedPartialDate): number | null {
  let age = end.year - birth.year;

  if (birth.month !== undefined && end.month !== undefined) {
    if (end.month < birth.month) {
      age -= 1;
    } else if (
      end.month === birth.month &&
      birth.day !== undefined &&
      end.day !== undefined &&
      end.day < birth.day
    ) {
      age -= 1;
    }
  }

  return age >= 0 ? age : null;
}

/**
 * Formats a member's age (living or at passing) accounting for month and day when available.
 */
export function formatMemberAge(
  birthDate?: string,
  deathDate?: string,
  isLiving = true,
  referenceDate: Date = new Date()
): string | null {
  const birth = parsePartialDate(birthDate);
  if (!birth) return null;

  if (isLiving) {
    const end: ParsedPartialDate = {
      year: referenceDate.getFullYear(),
      month: referenceDate.getMonth() + 1,
      day: referenceDate.getDate(),
    };
    const age = computeAgeBetween(birth, end);
    if (age === null) return null;
    if (age === 0) return 'Under 1 year old';
    return age === 1 ? '1 year old' : `${age} years old`;
  }

  const death = parsePartialDate(deathDate);
  if (!death) return null;
  const ageAtPassing = computeAgeBetween(birth, death);
  if (ageAtPassing === null) return null;
  return `Passed at age ${ageAtPassing}`;
}
