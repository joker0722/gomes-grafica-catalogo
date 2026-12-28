'use strict';

/**
 * Gera um segredo TOTP (Base32, RFC 6238) compatível com Google Authenticator, Authy e Microsoft Authenticator.
 * Uso: node scripts/setup-admin-2fa.js
 */
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function toBase32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

const secret = toBase32(crypto.randomBytes(20));
const issuer = encodeURIComponent('Gomes Grafica Admin');
const account = encodeURIComponent('admin@gomesgrafica');
const otpauthUrl = `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

console.log('==========================================================');
console.log('  2FA (TOTP) para o Painel Administrativo — Gomes Gráfica');
console.log('==========================================================');
console.log('');
console.log('1) Adicione esta linha ao seu arquivo .env:');
console.log(`   ADMIN_TOTP_SECRET=${secret}`);
console.log('');
console.log('2) No Google Authenticator / Authy, escolha "Inserir chave de configuração":');
console.log(`   Conta: Gomes Grafica Admin`);
console.log(`   Chave: ${secret}`);
console.log('   Tipo: Baseado no tempo (30s, 6 dígitos)');
console.log('');
console.log('   URI otpauth (caso use leitor/gerenciador de senhas):');
console.log(`   ${otpauthUrl}`);
console.log('');
console.log('3) Reinicie o servidor. A partir daí o login exigirá Chave + Código 2FA.');
console.log('==========================================================');
