import { pairContext } from './pairCatalog';
import { bySurname } from './surname-usage.json';

export const {
  direct: surnamePreference, score: surnameScore, fit: surnameFit,
} = pairContext.surnameContext(bySurname);
