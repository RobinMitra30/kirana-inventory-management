import dotenv from "dotenv";
dotenv.config();

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  appUrl: string;
  firebaseProjectId?: string;
  firebaseClientEmail?: string;
  firebasePrivateKey?: string;
  geminiApiKey?: string;
  olostepApiKey?: string;
}

export interface ConfigValidationError {
  variable: string;
  message: string;
}

/**
 * Validates environment variables according to environment rules.
 * Does not expose or print secret values in error messages.
 */
export function validateEnv(
  envObj: Record<string, string | undefined> = process.env,
  options?: { requireFirebase?: boolean }
): { config?: AppConfig; errors: ConfigValidationError[] } {
  const errors: ConfigValidationError[] = [];

  // NODE_ENV
  const nodeEnvVal = envObj.NODE_ENV || 'development';
  if (!['development', 'production', 'test'].includes(nodeEnvVal)) {
    errors.push({ variable: 'NODE_ENV', message: 'is invalid (must be development, production, or test).' });
  }
  const nodeEnv = nodeEnvVal as 'development' | 'production' | 'test';

  // PORT
  const portVal = envObj.PORT !== undefined ? envObj.PORT : '3000';
  const port = typeof portVal === 'number' ? portVal : parseInt(String(portVal), 10);
  if (isNaN(port) || port <= 0 || port > 65535) {
    errors.push({ variable: 'PORT', message: 'is invalid (must be an integer between 1 and 65535).' });
  }

  // APP_URL
  const appUrl = envObj.APP_URL || 'http://localhost:3000';

  // GEMINI_API_KEY (Optional)
  const geminiApiKey = envObj.GEMINI_API_KEY;

  // OLOSTEP_API_KEY (Optional - used for Live Supplier Intelligence)
  const rawOlostepKey = envObj.OLOSTEP_API_KEY;
  const olostepApiKey =
    typeof rawOlostepKey === 'string' && rawOlostepKey.trim().length > 0
      ? rawOlostepKey.trim()
      : undefined;

  // Firebase credentials check
  const requireFirebase = options?.requireFirebase ?? (nodeEnv === 'production');
  const firebaseProjectId = envObj.FIREBASE_PROJECT_ID;
  const firebaseClientEmail = envObj.FIREBASE_CLIENT_EMAIL;
  const rawPrivateKey = envObj.FIREBASE_PRIVATE_KEY;

  if (requireFirebase || firebaseProjectId || firebaseClientEmail || rawPrivateKey) {
    if (!firebaseProjectId) {
      errors.push({ variable: 'FIREBASE_PROJECT_ID', message: 'is missing.' });
    }
    if (!firebaseClientEmail) {
      errors.push({ variable: 'FIREBASE_CLIENT_EMAIL', message: 'is missing.' });
    } else if (!String(firebaseClientEmail).includes('@') || !String(firebaseClientEmail).includes('.')) {
      errors.push({ variable: 'FIREBASE_CLIENT_EMAIL', message: 'is invalid.' });
    }
    if (!rawPrivateKey) {
      errors.push({ variable: 'FIREBASE_PRIVATE_KEY', message: 'is missing.' });
    } else {
      const normalizedKey = String(rawPrivateKey).replace(/\\n/g, '\n');
      if (!normalizedKey.includes('-----BEGIN PRIVATE KEY-----') || !normalizedKey.includes('-----END PRIVATE KEY-----')) {
        errors.push({ variable: 'FIREBASE_PRIVATE_KEY', message: 'is invalid.' });
      }
    }
  }

  const config: AppConfig = {
    nodeEnv,
    port: isNaN(port) ? 3000 : port,
    appUrl,
    firebaseProjectId,
    firebaseClientEmail,
    firebasePrivateKey: rawPrivateKey ? String(rawPrivateKey).replace(/\\n/g, '\n') : undefined,
    geminiApiKey,
    olostepApiKey,
  };

  if (errors.length > 0) {
    return { errors };
  }

  return { config, errors: [] };
}

/**
 * Loads and validates configuration, exiting the process on failure (fail-fast).
 */
export function loadConfig(
  envObj: Record<string, string | undefined> = process.env,
  options?: { requireFirebase?: boolean }
): AppConfig {
  const isProd = envObj.NODE_ENV === 'production';
  const isVercel = envObj.VERCEL === '1' || envObj.VERCEL === 'true';
  const requireFirebase = options?.requireFirebase ?? (isProd && !isVercel);
  const { config, errors } = validateEnv(envObj, { requireFirebase });

  if (errors.length > 0 || !config) {
    console.error("Configuration validation failed:");
    errors.forEach(err => {
      console.error(`- ${err.variable} ${err.message}`);
    });
    process.exit(1);
  }

  return config;
}
