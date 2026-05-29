import { registerAs } from '@nestjs/config';

export default registerAs('agents', () => ({
  serviceToken:
    process.env.AGENT_SERVICE_TOKEN?.trim() ||
    process.env.DEEPTUTOR_SERVICE_TOKEN?.trim() ||
    '',
  orchestratorEnabled: process.env.ORCHESTRATOR_ENABLED !== 'false',
}));
