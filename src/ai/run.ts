import { runClaude, testConnection as testClaude, type RunOptions, type RunResult } from './claude';
import { runGemini, testGemini } from './gemini';
import { aiPrefs } from './settings';

/** Ejecuta un agente con el proveedor elegido en Perfil (Gemini gratis o Claude). */
export function runAgent(o: RunOptions): Promise<RunResult> {
  return aiPrefs.get().provider === 'gemini' ? runGemini(o) : runClaude(o);
}

export function testProvider(): Promise<string> {
  return aiPrefs.get().provider === 'gemini' ? testGemini() : testClaude();
}
