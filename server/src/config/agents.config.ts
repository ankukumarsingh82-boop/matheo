import { registerAs } from '@nestjs/config';

const isDisabled = (value: string | undefined): boolean => value?.trim().toLowerCase() === 'false';

export default registerAs('agents', () => {
  const serviceTokens = [
    process.env.AGENT_SERVICE_TOKEN?.trim(),
    process.env.DEEPTUTOR_SERVICE_TOKEN?.trim(),
  ].filter((token): token is string => Boolean(token));

  return {
    serviceToken: serviceTokens[0] ?? '',
    serviceTokens,
    orchestratorEnabled:
      !isDisabled(process.env.TUTORING_ORCHESTRATOR_ENABLED) &&
      !isDisabled(process.env.ORCHESTRATOR_ENABLED),
  };
});
