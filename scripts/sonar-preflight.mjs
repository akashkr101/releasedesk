import { pathToFileURL } from 'node:url';

export function validateSonarConfiguration(env = process.env) {
  const errors = [];
  const host = env.SONAR_HOST_URL?.trim();
  const token = env.SONAR_TOKEN?.trim();

  if (!host) errors.push('Set the SONAR_HOST_URL repository variable to your reachable SonarQube HTTPS URL.');
  else {
    try {
      const url = new URL(host);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
        errors.push('SONAR_HOST_URL must be an HTTPS base URL without credentials, query parameters, or a fragment.');
      }
    } catch {
      errors.push('SONAR_HOST_URL must be a valid HTTPS base URL.');
    }
  }
  if (!token) errors.push('Set SONAR_TOKEN as a repository secret using a SonarQube project-analysis token.');
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const errors = validateSonarConfiguration();
  if (errors.length) {
    console.error(`SonarQube preflight failed:\n- ${errors.join('\n- ')}`);
    process.exitCode = 1;
  } else {
    console.log('SonarQube configuration is present and the host URL is valid.');
  }
}
