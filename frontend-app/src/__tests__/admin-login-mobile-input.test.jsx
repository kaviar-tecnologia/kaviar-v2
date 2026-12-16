import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const source = readFileSync(resolve(__dirname, '../components/admin/AdminLogin.jsx'), 'utf8');
const emailInput = source.slice(source.indexOf('type="email"'), source.indexOf('type="password"'));

describe('AdminLogin mobile keyboard attributes', () => {
  it('disables capitalization and autocorrect on the e-mail field', () => {
    expect(emailInput).toContain('autoCapitalize="none"');
    expect(emailInput).toContain('autoCorrect="off"');
    expect(emailInput).toContain('spellCheck={false}');
    expect(emailInput).toContain('autoComplete="username"');
  });
  it('trims only the e-mail when submitting; the password is sent as typed', () => {
    expect(source).toContain('email: email.trim(), password');
    expect(source).not.toContain('password.trim()');
  });
});
