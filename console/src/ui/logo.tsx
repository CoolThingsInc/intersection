import anthropic from '@lobehub/icons-static-svg/icons/anthropic.svg?raw'
import azure from '@lobehub/icons-static-svg/icons/azure.svg?raw'
import bedrock from '@lobehub/icons-static-svg/icons/bedrock.svg?raw'
import cerebras from '@lobehub/icons-static-svg/icons/cerebras.svg?raw'
import claudecode from '@lobehub/icons-static-svg/icons/claudecode.svg?raw'
import codex from '@lobehub/icons-static-svg/icons/codex.svg?raw'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek.svg?raw'
import fireworks from '@lobehub/icons-static-svg/icons/fireworks.svg?raw'
import gemini from '@lobehub/icons-static-svg/icons/gemini.svg?raw'
import groq from '@lobehub/icons-static-svg/icons/groq.svg?raw'
import lmstudio from '@lobehub/icons-static-svg/icons/lmstudio.svg?raw'
import mistral from '@lobehub/icons-static-svg/icons/mistral.svg?raw'
import nvidia from '@lobehub/icons-static-svg/icons/nvidia.svg?raw'
import ollama from '@lobehub/icons-static-svg/icons/ollama.svg?raw'
import openai from '@lobehub/icons-static-svg/icons/openai.svg?raw'
import opencode from '@lobehub/icons-static-svg/icons/opencode.svg?raw'
import openrouter from '@lobehub/icons-static-svg/icons/openrouter.svg?raw'
import together from '@lobehub/icons-static-svg/icons/together.svg?raw'
import vertex from '@lobehub/icons-static-svg/icons/vertexai.svg?raw'
import vllm from '@lobehub/icons-static-svg/icons/vllm.svg?raw'
import xai from '@lobehub/icons-static-svg/icons/xai.svg?raw'
import { Plug, SquareTerminal } from 'lucide-react'

// Only the shape is used, in one ink: a list of providers is not a sticker board.
const shapes: Record<string, string> = { anthropic, azure, bedrock, cerebras, claudecode, codex, deepseek, fireworks, gemini, groq, lmstudio, mistral, nvidia, ollama, openai, opencode, openrouter, together, vertex, vllm, xai }
// `openai-2`, `amazon-bedrock` and `lm-studio` are named after what they are. Any other name is known by its kind.
const known = (id: string, kind = '') => [...id.split('-'), id.replaceAll('-', ''), kind].find(word => word in shapes)
// Whoever has no shape is known by the letters of the name.
export function Logo({ of, kind }: { of: string; kind?: string }) {
  const shape = known(of, kind)
  return shape ? <span className="tile" aria-hidden dangerouslySetInnerHTML={{ __html: shapes[shape] }} /> : <span className="tile" aria-hidden>{of === 'omp' ? <SquareTerminal /> : of === 'other' ? <Plug /> : <b>{of.split('-').slice(0, 2).map(w => w[0]).join('').toUpperCase()}</b>}</span>
}
