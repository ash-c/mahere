import { describe, expect, it } from 'vitest';
import { DomainError } from '../errors.js';
import {
  ITEM_REF_RE,
  PROJECT_KEY_RE,
  STATUS_KEY_RE,
  UUID_RE,
  parseItemIdentifier,
  parseProjectIdentifier,
} from './identifiers.js';

const SAMPLE_UUID = '550e8400-e29b-41d4-a716-446655440000';

describe('identifiers', () => {
  it('validates regex patterns', () => {
    expect(UUID_RE.test(SAMPLE_UUID)).toBe(true);
    expect(UUID_RE.test(SAMPLE_UUID.toUpperCase())).toBe(true);
    expect(UUID_RE.test('not-a-uuid')).toBe(false);

    expect(PROJECT_KEY_RE.test('WEB')).toBe(true);
    expect(PROJECT_KEY_RE.test('A1')).toBe(true);
    expect(PROJECT_KEY_RE.test('A')).toBe(false);
    expect(PROJECT_KEY_RE.test('1ABC')).toBe(false);
    expect(PROJECT_KEY_RE.test('ABCDEFGHIJK')).toBe(false);

    expect(STATUS_KEY_RE.test('todo')).toBe(true);
    expect(STATUS_KEY_RE.test('in_progress')).toBe(true);
    expect(STATUS_KEY_RE.test('a')).toBe(true);
    expect(STATUS_KEY_RE.test('In_Progress')).toBe(false);
    expect(STATUS_KEY_RE.test('1_todo')).toBe(false);
    expect(STATUS_KEY_RE.test('in-progress')).toBe(false);
  });

  it('never matches UUIDs against ITEM_REF_RE', () => {
    expect(ITEM_REF_RE.test(SAMPLE_UUID)).toBe(false);
    expect(ITEM_REF_RE.test('a1b2c3d4-1234-5678-90ab-cdef12345678')).toBe(false);
  });

  it('parses project UUIDs and case-insensitive keys', () => {
    expect(parseProjectIdentifier(SAMPLE_UUID)).toEqual({
      kind: 'id',
      value: SAMPLE_UUID,
    });
    expect(parseProjectIdentifier(SAMPLE_UUID.toUpperCase())).toEqual({
      kind: 'id',
      value: SAMPLE_UUID,
    });
    expect(parseProjectIdentifier('web')).toEqual({ kind: 'key', value: 'WEB' });
    expect(parseProjectIdentifier(' App2 ')).toEqual({ kind: 'key', value: 'APP2' });
  });

  it('throws 404 not_found for invalid project identifiers', () => {
    for (const invalid of ['', 'a', '1WEB', 'WEB-1', 'ABCDEFGHIJK', 'web_app']) {
      expect(() => parseProjectIdentifier(invalid)).toThrowError(DomainError);
      try {
        parseProjectIdentifier(invalid);
      } catch (err) {
        expect(err).toBeInstanceOf(DomainError);
        expect((err as DomainError).code).toBe('not_found');
        expect((err as DomainError).status).toBe(404);
      }
    }
  });

  it('parses item UUIDs and case-insensitive refs', () => {
    expect(parseItemIdentifier(SAMPLE_UUID)).toEqual({
      kind: 'id',
      value: SAMPLE_UUID,
    });
    expect(parseItemIdentifier('WEB-12')).toEqual({
      kind: 'ref',
      projectKey: 'WEB',
      number: 12,
    });
    expect(parseItemIdentifier('web-1')).toEqual({
      kind: 'ref',
      projectKey: 'WEB',
      number: 1,
    });
    expect(parseItemIdentifier(' App2-99 ')).toEqual({
      kind: 'ref',
      projectKey: 'APP2',
      number: 99,
    });
  });

  it('throws 404 not_found for invalid item identifiers', () => {
    for (const invalid of [
      '',
      'WEB',
      'WEB-0',
      'WEB--1',
      'A-1',
      '1A-1',
      'ABCDEFGHIJK-1',
      'WEB-2147483648',
      'not-an-item-ref',
    ]) {
      expect(() => parseItemIdentifier(invalid)).toThrowError(DomainError);
      try {
        parseItemIdentifier(invalid);
      } catch (err) {
        expect(err).toBeInstanceOf(DomainError);
        expect((err as DomainError).code).toBe('not_found');
        expect((err as DomainError).status).toBe(404);
      }
    }
  });
});
