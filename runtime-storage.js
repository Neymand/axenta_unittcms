import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export function prepareRuntimeStorage(databasePath, configuredSecret) {
  const directory = path.dirname(databasePath);
  fs.mkdirSync(directory, { recursive: true });

  const backupPath = path.join(directory, 'database-backup.sqlite');
  if (!fs.existsSync(databasePath) && fs.existsSync(backupPath)) {
    try {
      fs.copyFileSync(backupPath, databasePath, fs.constants.COPYFILE_EXCL);
      console.log('Initialized working database from database-backup.sqlite.');
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }

  if (configuredSecret) return configuredSecret;

  const secretPath = path.join(directory, '.jwt-secret');
  try {
    fs.writeFileSync(secretPath, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }

  const secret = fs.readFileSync(secretPath, 'utf8').trim();
  if (!secret) throw new Error(`The signing key file is empty: ${secretPath}`);
  return secret;
}
