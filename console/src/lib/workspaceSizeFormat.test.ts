import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatCpu,
  formatPricePerHour,
  formatWon,
} from './workspaceSizeFormat';

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

describe('formatCpu', () => {
  it.each([
    [500, '0.5 vCPU'],
    [1000, '1 vCPU'],
    [2000, '2 vCPU'],
    [250, '0.25 vCPU'],
    [125, '0.125 vCPU'],
  ])('%i 밀리코어 → %s', (millicores, expected) => {
    expect(formatCpu(millicores)).toBe(expected);
  });
});

describe('formatBytes', () => {
  it.each([
    [512 * MIB, '512 MiB'],
    [GIB, '1 GiB'],
    [1.5 * GIB, '1.5 GiB'],
    [5 * GIB, '5 GiB'],
    [20 * GIB, '20 GiB'],
    [GIB - MIB, '1023 MiB'],
    // 1 GiB 바로 아래는 MiB로 반올림하면 1024라 GiB로 보인다.
    [GIB - 1, '1 GiB'],
    [GIB - 0.04 * MIB, '1 GiB'],
    [GIB - 0.1 * MIB, '1023.9 MiB'],
    [1.46 * GIB, '1.5 GiB'],
    [1.44 * GIB, '1.4 GiB'],
    [1.25 * GIB, '1.3 GiB'],
  ])('%i 바이트 → %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
});

describe('formatPricePerHour', () => {
  it.each([
    [100, '시간당 100원'],
    [0, '시간당 0원'],
    [1200, '시간당 1,200원'],
    [1234567, '시간당 1,234,567원'],
  ])('%i → %s', (price, expected) => {
    expect(formatPricePerHour(price)).toBe(expected);
  });
});

describe('formatWon', () => {
  it.each([
    [100, '100원'],
    [0, '0원'],
    [1234567, '1,234,567원'],
  ])('%i → %s', (price, expected) => {
    expect(formatWon(price)).toBe(expected);
  });
});
