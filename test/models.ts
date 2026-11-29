// The scripted stand-in for the models behind the Model Gateway. Tests hand it to gateway() in place of the
// providers; the gateway itself (the log, the cost) runs as it does in production.
import { DIMENSIONS, type Ask, type Models, type Question } from "@/lib/gateway";

export type Script = {
  // Groups of phrases that mean the same thing. A text that holds a phrase of a group lies next to every
  // other text that holds a phrase of that group, and far from the rest.
  alike?: string[][];
  // Groups that are alike only faintly: a phrase of such a group draws two texts together a little.
  faint?: string[][];
  // What the model writes when asked for an answer, given the prompt it was sent and the whole request. Left
  // out: an empty order. If it throws, the provider failed that call.
  answer?: (prompt: string, ask: Ask) => unknown;
  // What the other vendor's model writes when asked for a second opinion, given the prompt and the whole
  // question. Left out: it agrees. If it throws, the provider failed that call.
  opinion?: (prompt: string, question: Question) => unknown;
  // The model writes this instead of JSON.
  babble?: string;
  // The provider read this many tokens of each request from its cache, and wrote this many to it.
  cacheRead?: number;
  cacheWritten?: number;
  // The embedding model returns vectors of this size instead of the agreed one.
  dimensions?: number;
  // The provider is down: every call fails with this message.
  down?: string;
};

export function scripted(script: Script = {}): Models {
  const vector = (text: string) => {
    const v = new Array<number>(script.dimensions ?? DIMENSIONS).fill(0);
    // A little in common with everything, so no text is the zero vector.
    v[0] = 0.1;
    const holds = (group: string[]) => group.some((phrase) => text.toLowerCase().includes(phrase.toLowerCase()));
    (script.alike ?? []).forEach((group, i) => { if (holds(group)) v[i + 1] = 1; });
    (script.faint ?? []).forEach((group, i) => { if (holds(group)) v[DIMENSIONS - 1 - i] = 0.3; });
    return v;
  };
  // What a model wrote in answer to a question, with the tokens a provider would count.
  const written = (question: Question, answer: unknown) => {
    if (script.down) throw new Error(script.down);
    const text = script.babble ?? JSON.stringify(answer);
    const tokens = Math.ceil((question.system.length + question.prompt.length) / 4);
    const [cacheRead, cacheWritten] = [script.cacheRead ?? 0, script.cacheWritten ?? 0];
    return { text, stopped: "end_turn", inputTokens: tokens - cacheRead - cacheWritten, cacheRead, cacheWritten, outputTokens: Math.ceil(text.length / 4) };
  };
  return {
    async embed(_model, _as, inputs) {
      if (script.down) throw new Error(script.down);
      return { vectors: inputs.map((i) => vector(`${i.title ?? ""} ${i.text}`)), tokens: Math.ceil(inputs.reduce((n, i) => n + i.text.length, 0) / 4) };
    },
    generate: async (_model, ask) => written(ask, script.answer ? script.answer(ask.prompt, ask) : { order: [] }),
    secondOpinion: async (_model, question) =>
      written(question, script.opinion ? script.opinion(question.prompt, question) : { parts: [], verdict: "AGREE", reasoning: "The passage says this in so many words." }),
  };
}
