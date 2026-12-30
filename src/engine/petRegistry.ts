/**
 * Scoped live 3D coordination registry between ChibiCharacter and PetCompanion(s)
 * so "去撸宠" walks Chibi up to the real live pet, stops the pet to turn & nuzzle,
 * and plays synchronized petting + heart animations without cross-member collisions.
 */

export interface LivePetState {
  id: string;
  name: string;
  x: number;
  z: number;
}

export interface ActivePettingSession {
  scope: string;
  petId: string;
  petName: string;
  chibiX: number;
  chibiZ: number;
  /** Timestamp when petting ends */
  until: number;
}

const livePets = new Map<string, LivePetState>();
let activeSession: ActivePettingSession | null = null;

function makeKey(scope: string, petId: string): string {
  return `${scope}:${petId}`;
}

export function reportPetPosition(pet: LivePetState, scope = 'solo') {
  livePets.set(makeKey(scope, pet.id), pet);
}

export function unregisterPetPosition(petId: string, scope = 'solo') {
  livePets.delete(makeKey(scope, petId));
}

export function getLivePet(petId?: string, scope = 'solo'): LivePetState | null {
  if (petId) {
    const exact = livePets.get(makeKey(scope, petId));
    if (exact) return exact;
  }
  const prefix = `${scope}:`;
  for (const [key, val] of livePets.entries()) {
    if (key.startsWith(prefix)) return val;
  }
  return null;
}

export function startPettingSession(
  session: Omit<ActivePettingSession, 'scope'> & { scope?: string }
) {
  activeSession = {
    ...session,
    scope: session.scope || 'solo',
  };
}

export function clearPettingSession() {
  activeSession = null;
}

export function getActivePettingForPet(
  petId: string,
  scope = 'solo'
): ActivePettingSession | null {
  if (!activeSession) return null;
  if (Date.now() > activeSession.until) {
    activeSession = null;
    return null;
  }
  return activeSession.scope === scope && activeSession.petId === petId
    ? activeSession
    : null;
}
