/** Pre-randomized study arms P001–P040 (canonical source of truth). */
export type StudyArm = 'treatment' | 'control';

export const PARTICIPANT_ARMS: Record<string, StudyArm> = {
  P001: 'control',
  P002: 'treatment',
  P003: 'control',
  P004: 'treatment',
  P005: 'treatment',
  P006: 'treatment',
  P007: 'control',
  P008: 'treatment',
  P009: 'treatment',
  P010: 'control',
  P011: 'treatment',
  P012: 'treatment',
  P013: 'control',
  P014: 'treatment',
  P015: 'treatment',
  P016: 'control',
  P017: 'treatment',
  P018: 'control',
  P019: 'treatment',
  P020: 'control',
  P021: 'treatment',
  P022: 'control',
  P023: 'treatment',
  P024: 'control',
  P025: 'treatment',
  P026: 'control',
  P027: 'treatment',
  P028: 'control',
  P029: 'treatment',
  P030: 'control',
  P031: 'treatment',
  P032: 'control',
  P033: 'treatment',
  P034: 'control',
  P035: 'treatment',
  P036: 'control',
  P037: 'treatment',
  P038: 'control',
  P039: 'treatment',
  P040: 'control',
};

export function resolveParticipantId(search: string): string | null {
  const params = new URLSearchParams(search);
  const pid = params.get('pid')?.trim().toUpperCase();
  if (!pid) return null;
  return PARTICIPANT_ARMS[pid] ? pid : null;
}

export function armForParticipant(participantId: string | null): StudyArm | null {
  if (!participantId) return null;
  return PARTICIPANT_ARMS[participantId] ?? null;
}
