import { analyzeBazi } from '../bazi/strengthAnalysis';
import { registerBaziAnalyzer } from './namingPersistenceCore';

registerBaziAnalyzer(analyzeBazi);

export * from './namingPersistenceCore';
