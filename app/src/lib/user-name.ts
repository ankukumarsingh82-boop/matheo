export function getDisplayName(name: string | null | undefined, fallback = 'Learner') {
  const cleaned = name?.trim();
  return cleaned || fallback;
}

export function getFirstName(name: string | null | undefined, fallback = 'there') {
  const displayName = getDisplayName(name, fallback);
  return displayName.split(' ').find(Boolean) || fallback;
}

export function getInitials(name: string | null | undefined, fallback = 'M') {
  const cleaned = name?.trim();
  if (!cleaned) return fallback;
  const initials = cleaned
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
  return initials || fallback;
}
