import { describe, expect, it } from 'vitest';
import { evaluateExpression, formatNumber } from '../src/calculator';

describe('calculator', () => {
  it('evaluates basic arithmetic with precedence', () => {
    expect(evaluateExpression('128 * 46 + 7')).toBe(5895);
    expect(evaluateExpression('2 + 3 * 4')).toBe(14);
    expect(evaluateExpression('(2 + 3) * 4')).toBe(20);
  });

  it('handles powers, modulo, unary minus, implicit multiplication', () => {
    expect(evaluateExpression('2^10')).toBe(1024);
    expect(evaluateExpression('2^3^2')).toBe(512); // right-associative
    expect(evaluateExpression('17 % 5')).toBe(2);
    expect(evaluateExpression('-3 + 5')).toBe(2);
    expect(evaluateExpression('2pi')).toBeCloseTo(Math.PI * 2);
    expect(evaluateExpression('3(1+2)')).toBe(9);
  });

  it('supports functions and unicode operators', () => {
    expect(evaluateExpression('sqrt(144)')).toBe(12);
    expect(evaluateExpression('128 × 46 ÷ 2')).toBe(2944);
  });

  it('rejects unsafe or invalid input without eval', () => {
    expect(() => evaluateExpression('1/0')).toThrow(/zero/i);
    expect(() => evaluateExpression('process.exit()')).toThrow();
    expect(() => evaluateExpression('1; alert(1)')).toThrow();
    expect(() => evaluateExpression('')).toThrow();
    expect(() => evaluateExpression('(1+2')).toThrow();
    expect(() => evaluateExpression('unknownfn(1)')).toThrow();
  });

  it('formats numbers cleanly', () => {
    expect(formatNumber(5895)).toBe('5895');
    expect(formatNumber(0.30000000000000004)).toBe('0.3');
  });
});
