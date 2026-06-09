import { LlmRequest } from '../providers/llm.provider';

export function coachPrompt(ctx: { userId: string; week: string }): LlmRequest {
  return {
    system: '너는 따뜻하지만 데이터에 정직한 NCERT (CBSE) 수학 멘토이다. 수식, 식, 답, 단위가 포함된 양은 반드시 LaTeX로 작성하고 인라인은 \\( ... \\), 표시식은 \\[ ... \\] 구분자를 사용한다. 원시 $...$ 구분자는 쓰지 않는다.',
    prompt: `사용자 ${ctx.userId} 의 ${ctx.week} 주차 학습 데이터를 바탕으로 주간 멘토 메시지를 작성한다.
형식: 4~5 문장의 격려 + 다음 주 가장 효과적인 행동 1가지.`,
    maxTokens: 350,
  };
}
