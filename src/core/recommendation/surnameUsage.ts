import { pairContext, soundKey } from './pairCatalog';
import { bySurname } from './surname-usage.json';

const byReading = new Map(Object.keys(bySurname).filter((family) => [...family].length === 1)
  .map((family) => [soundKey(family), family]));

export function familiarSurname(char: string) {
  return hasSurnameProfile(char) ? char : byReading.get(soundKey(char));
}

export function hasSurnameProfile(surname: string) {
  return Object.prototype.hasOwnProperty.call(bySurname, surname);
}

export const {
  direct: surnamePreference, score: surnameScore, fit: surnameFit, createFitter: createSurnameFitter,
} = pairContext.surnameContext(bySurname);
