import { useState, useEffect, useRef } from 'react'
import Editor from '@monaco-editor/react'
import './App.css'

declare global {
  interface Window {
    loadPyodide: any;
    pyodide: any;
  }
}

// Default template from the user
const defaultTemplate = `{%- set image_count = namespace(value=0) %}
{%- set video_count = namespace(value=0) %}
{%- macro render_content(content, do_vision_count, is_system_content=false) %}
    {%- if content is string %}
        {{- content }}
    {%- elif content is iterable and content is not mapping %}
        {%- for item in content %}
            {%- if 'image' in item or 'image_url' in item or item.type == 'image' %}
                {%- if is_system_content %}
                    {{- raise_exception('System message cannot contain images.') }}
                {%- endif %}
                {%- if do_vision_count %}
                    {%- set image_count.value = image_count.value + 1 %}
                {%- endif %}
                {%- if add_vision_id %}
                    {{- 'Picture ' ~ image_count.value ~ ': ' }}
                {%- endif %}
                {{- '<|vision_start|><|image_pad|><|vision_end|>' }}
            {%- elif 'video' in item or item.type == 'video' %}
                {%- if is_system_content %}
                    {{- raise_exception('System message cannot contain videos.') }}
                {%- endif %}
                {%- if do_vision_count %}
                    {%- set video_count.value = video_count.value + 1 %}
                {%- endif %}
                {%- if add_vision_id %}
                    {{- 'Video ' ~ video_count.value ~ ': ' }}
                {%- endif %}
                {{- '<|vision_start|><|video_pad|><|vision_end|>' }}
            {%- elif 'text' in item %}
                {{- item.text }}
            {%- else %}
                {{- raise_exception('Unexpected item type in content.') }}
            {%- endif %}
        {%- endfor %}
    {%- elif content is none or content is undefined %}
        {{- '' }}
    {%- else %}
        {{- raise_exception('Unexpected content type.') }}
    {%- endif %}
{%- endmacro %}
{%- if not messages %}
    {{- raise_exception('No messages provided.') }}
{%- endif %}
{%- if tools and tools is iterable and tools is not mapping %}
    {{- '<|im_start|>system\\n' }}
    {{- "# Tools\\n\\nYou have access to the following functions:\\n\\n<tools>" }}
    {%- for tool in tools %}
        {{- "\\n" }}
        {{- tool | tojson }}
    {%- endfor %}
    {{- "\\n</tools>" }}
    {{- '\\n\\nIf you choose to call a function ONLY reply in the following format with NO suffix:\\n\\n<tool_call>\\n<function=example_function_name>\\n<parameter=example_parameter_1>\\nvalue_1\\n</parameter>\\n<parameter=example_parameter_2>\\nThis is the value for the second parameter\\nthat can span\\nmultiple lines\\n</parameter>\\n</function>\\n</tool_call>\\n\\n<IMPORTANT>\\nReminder:\\n- Function calls MUST follow the specified format: an inner <function=...></function> block must be nested within <tool_call></tool_call> XML tags\\n- Required parameters MUST be specified\\n- You may provide optional reasoning for your function call in natural language BEFORE the function call, but NOT after\\n- If there is no function call available, answer the question like normal with your current knowledge and do not tell the user about function calls\\n</IMPORTANT>' }}
    {%- if messages[0].role == 'system' %}
        {%- set content = render_content(messages[0].content, false, true)|trim %}
        {%- if content %}
            {{- '\\n\\n' + content }}
        {%- endif %}
    {%- endif %}
    {{- '<|im_end|>\\n' }}
{%- else %}
    {%- if messages[0].role == 'system' %}
        {%- set content = render_content(messages[0].content, false, true)|trim %}
        {{- '<|im_start|>system\\n' + content + '<|im_end|>\\n' }}
    {%- endif %}
{%- endif %}
{%- set ns = namespace(multi_step_tool=true, last_query_index=messages|length - 1) %}
{%- for message in messages[::-1] %}
    {%- set index = (messages|length - 1) - loop.index0 %}
    {%- if ns.multi_step_tool and message.role == "user" %}
        {%- set content = render_content(message.content, false)|trim %}
        {%- if not(content.startswith('<tool_response>') and content.endswith('</tool_response>')) %}
            {%- set ns.multi_step_tool = false %}
            {%- set ns.last_query_index = index %}
        {%- endif %}
    {%- endif %}
{%- endfor %}
{%- if ns.multi_step_tool %}
    {{- raise_exception('No user query found in messages.') }}
{%- endif %}
{%- for message in messages %}
    {%- set content = render_content(message.content, true)|trim %}
    {%- if message.role == "system" %}
        {%- if not loop.first %}
            {{- raise_exception('System message must be at the beginning.') }}
        {%- endif %}
    {%- elif message.role == "user" %}
        {{- '<|im_start|>' + message.role + '\\n' + content + '<|im_end|>' + '\\n' }}
    {%- elif message.role == "assistant" %}
        {%- set reasoning_content = '' %}
        {%- if message.reasoning_content is string %}
            {%- set reasoning_content = message.reasoning_content %}
        {%- else %}
            {%- if '</think>' in content %}
                {%- set reasoning_content = content.split('</think>')[0].rstrip('\\n').split('<think>')[-1].lstrip('\\n') %}
                {%- set content = content.split('</think>')[-1].lstrip('\\n') %}
            {%- endif %}
        {%- endif %}
        {%- set reasoning_content = reasoning_content|trim %}
        {%- if loop.index0 > ns.last_query_index %}
            {{- '<|im_start|>' + message.role + '\\n<think>\\n' + reasoning_content + '\\n</think>\\n\\n' + content }}
        {%- else %}
            {{- '<|im_start|>' + message.role + '\\n' + content }}
        {%- endif %}
        {%- if message.tool_calls and message.tool_calls is iterable and message.tool_calls is not mapping %}
            {%- for tool_call in message.tool_calls %}
                {%- if tool_call.function is defined %}
                    {%- set tool_call = tool_call.function %}
                {%- endif %}
                {%- if loop.first %}
                    {%- if content|trim %}
                        {{- '\\n\\n<tool_call>\\n<function=' + tool_call.name + '>\\n' }}
                    {%- else %}
                        {{- '<tool_call>\\n<function=' + tool_call.name + '>\\n' }}
                    {%- endif %}
                {%- else %}
                    {{- '\\n<tool_call>\\n<function=' + tool_call.name + '>\\n' }}
                {%- endif %}
                {%- if tool_call.arguments is defined %}
                    {%- for args_name, args_value in tool_call.arguments|items %}
                        {{- '<parameter=' + args_name + '>\\n' }}
                        {%- set args_value = args_value | tojson | safe if args_value is mapping or (args_value is sequence and args_value is not string) else args_value | string %}
                        {{- args_value }}
                        {{- '\\n</parameter>\\n' }}
                    {%- endfor %}
                {%- endif %}
                {{- '</function>\\n</tool_call>' }}
            {%- endfor %}
        {%- endif %}
        {{- '<|im_end|>\\n' }}
    {%- elif message.role == "tool" %}
        {%- if loop.previtem and loop.previtem.role != "tool" %}
            {{- '<|im_start|>user' }}
        {%- endif %}
        {{- '\\n<tool_response>\\n' }}
        {{- content }}
        {{- '\\n</tool_response>' }}
        {%- if not loop.last and loop.nextitem.role != "tool" %}
            {{- '<|im_end|>\\n' }}
        {%- elif loop.last %}
            {{- '<|im_end|>\\n' }}
        {%- endif %}
    {%- else %}
        {{- raise_exception('Unexpected message role.') }}
    {%- endif %}
{%- endfor %}
{%- if add_generation_prompt %}
    {{- '<|im_start|>assistant\\n' }}
    {%- if enable_thinking is defined and enable_thinking is false %}
        {{- '<think>\\n\\n</think>\\n\\n' }}
    {%- else %}
        {{- '<think>\\n' }}
    {%- endif %}
{%- endif %}`;

const defaultContext = `{
  "messages": [
    {
      "role": "system",
      "content": "You are a helpful assistant."
    },
    {
      "role": "user",
      "content": [
        {
          "type": "text",
          "text": "What is in this image?"
        },
        {
          "type": "image",
          "image_url": "https://example.com/image.png"
        }
      ]
    }
  ],
  "tools": [],
  "add_vision_id": true,
  "add_generation_prompt": true
}`;

const templateLibrary: Record<string, string> = {
  "Qwen (Custom)": defaultTemplate,
  "Llama-3": `{{- bos_token }}
{%- if custom_tools is defined %}
    {%- set loop_messages = messages %}
{%- else %}
    {%- set loop_messages = messages %}
{%- endif %}
{%- for message in loop_messages %}
    {%- if message['role'] == 'system' %}
        {{- '<|start_header_id|>system<|end_header_id|>\\n\\n' + message['content'] + '<|eot_id|>' }}
    {%- elif message['role'] == 'user' %}
        {{- '<|start_header_id|>user<|end_header_id|>\\n\\n' + message['content'] + '<|eot_id|>' }}
    {%- elif message['role'] == 'assistant' %}
        {{- '<|start_header_id|>assistant<|end_header_id|>\\n\\n' + message['content'] + '<|eot_id|>' }}
    {%- endif %}
{%- endfor %}
{%- if add_generation_prompt %}
    {{- '<|start_header_id|>assistant<|end_header_id|>\\n\\n' }}
{%- endif %}`,
  "Mistral Instruct (v1/v2)": `{{ bos_token }}
{% for message in messages %}
    {% if message['role'] == 'user' %}
        {{ '[INST] ' + message['content'] + ' [/INST]' }}
    {% elif message['role'] == 'assistant' %}
        {{ message['content'] + eos_token }}
    {% endif %}
{% endfor %}`,
  "ChatML (Qwen/Zephyr)": `{% for message in messages %}
{% if loop.first and message['role'] != 'system' %}
{{ '<|im_start|>system\\nYou are a helpful assistant.<|im_end|>\\n' }}
{% endif %}
{{ '<|im_start|>' + message['role'] + '\\n' + message['content'] + '<|im_end|>\\n' }}
{% endfor %}
{% if add_generation_prompt %}
{{ '<|im_start|>assistant\\n' }}
{% endif %}`,
  "Gemma (Google)": `{{ bos_token }}{% if messages[0]['role'] == 'system' %}{{ raise_exception('System role not supported') }}{% endif %}{% for message in messages %}{% if (message['role'] == 'user') != (loop.index0 % 2 == 0) %}{{ raise_exception('Conversation roles must alternate user/assistant/user/assistant/...') }}{% endif %}{% if (message['role'] == 'assistant') %}{% set role = 'model' %}{% else %}{% set role = message['role'] %}{% endif %}{{ '<start_of_turn>' + role + '\\n' + message['content'] | trim + '<end_of_turn>\\n' }}{% endfor %}{% if add_generation_prompt %}{{'<start_of_turn>model\\n'}}{% endif %}`,
  "Phi-3 (Microsoft)": `{{ bos_token }}{% for message in messages %}{% if (message['role'] == 'user') %}{{'<|user|>' + '\\n' + message['content'] + '<|end|>' + '\\n' + '<|assistant|>' + '\\n'}}{% elif (message['role'] == 'assistant') %}{{message['content'] + '<|end|>' + '\\n'}}{% endif %}{% endfor %}`,
  "Cohere Command R": `{{ bos_token }}{% if messages[0]['role'] == 'system' %}{% set loop_messages = messages[1:] %}{% set system_message = messages[0]['content'] %}{% else %}{% set loop_messages = messages %}{% set system_message = '' %}{% endif %}{% if system_message != '' %}{{ '<|START_OF_TURN_TOKEN|><|SYSTEM_TOKEN|>' + system_message + '<|END_OF_TURN_TOKEN|>' }}{% endif %}{% for message in loop_messages %}{% if message['role'] == 'user' %}{{ '<|START_OF_TURN_TOKEN|><|USER_TOKEN|>' + message['content'] + '<|END_OF_TURN_TOKEN|>' }}{% elif message['role'] == 'assistant' %}{{ '<|START_OF_TURN_TOKEN|><|CHATBOT_TOKEN|>' + message['content'] + '<|END_OF_TURN_TOKEN|>' }}{% endif %}{% endfor %}{% if add_generation_prompt %}{{ '<|START_OF_TURN_TOKEN|><|CHATBOT_TOKEN|>' }}{% endif %}`,
  "DeepSeek Coder": `{% if messages[0]['role'] == 'system' %}{% set loop_messages = messages[1:] %}{% set system_message = messages[0]['content'] %}{% else %}{% set loop_messages = messages %}{% set system_message = 'You are an AI programming assistant, utilizing the DeepSeek Coder model, developed by DeepSeek Company, and you only answer questions related to computer science. For politically sensitive questions, security and privacy issues, and other non-computer science questions, you will refuse to answer.' %}{% endif %}{{ system_message + '\\n' }}{% for message in loop_messages %}{% if message['role'] == 'user' %}{{ '### Instruction:\\n' + message['content'] + '\\n' }}{% elif message['role'] == 'assistant' %}{{ '### Response:\\n' + message['content'] + '\\n<|EOT|>\\n' }}{% endif %}{% endfor %}{% if add_generation_prompt %}{{ '### Response:\\n' }}{% endif %}`,
  "Llama-2 Chat": `{% for message in messages %}{% if message['role'] == 'user' %}{{ bos_token + '[INST] ' + message['content'] + ' [/INST]' }}{% elif message['role'] == 'system' %}{{ bos_token + '[INST] <<SYS>>\\n' + message['content'] + '\\n<</SYS>>\\n\\n' }}{% elif message['role'] == 'assistant' %}{{ ' '  + message['content'] + ' ' + eos_token }}{% endif %}{% endfor %}`,
  "Vicuna": `{% if messages[0]['role'] == 'system' %}{% set loop_messages = messages[1:] %}{% set system_message = messages[0]['content'] %}{% else %}{% set loop_messages = messages %}{% set system_message = 'A chat between a curious user and an artificial intelligence assistant. The assistant gives helpful, detailed, and polite answers to the user\\'s questions.' %}{% endif %}{{ system_message }}{% for message in loop_messages %}{% if message['role'] == 'user' %}{{ ' USER: ' + message['content'] }}{% elif message['role'] == 'assistant' %}{{ ' ASSISTANT: ' + message['content'] + eos_token }}{% endif %}{% endfor %}{% if add_generation_prompt %}{{ ' ASSISTANT:' }}{% endif %}`,
  "Alpaca": `{% if messages[0]['role'] == 'system' %}{% set loop_messages = messages[1:] %}{% set system_message = messages[0]['content'] %}{% else %}{% set loop_messages = messages %}{% set system_message = 'Below is an instruction that describes a task. Write a response that appropriately completes the request.' %}{% endif %}{{ system_message + '\\n\\n' }}{% for message in loop_messages %}{% if message['role'] == 'user' %}{{ '### Instruction:\\n' + message['content'] + '\\n\\n' }}{% elif message['role'] == 'assistant' %}{{ '### Response:\\n' + message['content'] + eos_token + '\\n\\n' }}{% endif %}{% endfor %}{% if add_generation_prompt %}{{ '### Response:\\n' }}{% endif %}`,
  "Zephyr": `{% for message in messages %}\\n{% if message['role'] == 'user' %}\\n{{ '<|user|>\\n' + message['content'] + eos_token }}\\n{% elif message['role'] == 'system' %}\\n{{ '<|system|>\\n' + message['content'] + eos_token }}\\n{% elif message['role'] == 'assistant' %}\\n{{ '<|assistant|>\\n'  + message['content'] + eos_token }}\\n{% endif %}\\n{% if loop.last and add_generation_prompt %}\\n{{ '<|assistant|>' }}\\n{% endif %}\\n{% endfor %}`,
  "OpenChat 3.5": `{{ bos_token }}{% for message in messages %}{% if message['role'] == 'user' %}{{ 'GPT4 Correct User: ' + message['content'] + '<|end_of_turn|>' }}{% elif message['role'] == 'assistant' %}{{ 'GPT4 Correct Assistant: ' + message['content'] + '<|end_of_turn|>' }}{% elif message['role'] == 'system' %}{{ message['content'] + '<|end_of_turn|>' }}{% endif %}{% endfor %}{% if add_generation_prompt %}{{ 'GPT4 Correct Assistant:' }}{% endif %}`,
  "Yi-Chat": `{% for message in messages %}{% if message['role'] == 'system' %}{{ '<|im_start|>system\\n' + message['content'] + '<|im_end|>\\n' }}{% elif message['role'] == 'user' %}{{ '<|im_start|>user\\n' + message['content'] + '<|im_end|>\\n' }}{% elif message['role'] == 'assistant' %}{{ '<|im_start|>assistant\\n' + message['content'] + '<|im_end|>\\n' }}{% endif %}{% endfor %}{% if add_generation_prompt %}{{ '<|im_start|>assistant\\n' }}{% endif %}`
};

function App() {
  const [template, setTemplate] = useState<string>(defaultTemplate);
  const [contextJson, setContextJson] = useState<string>(defaultContext);
  const [output, setOutput] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [warning, setWarning] = useState<string>("");
  const [isPyodideReady, setIsPyodideReady] = useState<boolean>(false);
  const [theme, setTheme] = useState<string>("light");
  const pyodideRef = useRef<any>(null);

  useEffect(() => {
    async function initPyodide() {
      if (!window.loadPyodide) {
        setTimeout(initPyodide, 100);
        return;
      }
      try {
        const pyodide = await window.loadPyodide({
          indexURL: "https://cdn.jsdelivr.net/pyodide/v0.25.1/full/"
        });
        await pyodide.loadPackage("jinja2");
        
        // Define raise_exception macro globally in Jinja environment if needed
        // Or we can just let Python handle it in the script
        pyodideRef.current = pyodide;
        window.pyodide = pyodide;
        setIsPyodideReady(true);
      } catch (err) {
        console.error("Failed to load Pyodide:", err);
        setError("Failed to load Pyodide. Check console.");
      }
    }
    initPyodide();
  }, []);

  useEffect(() => {
    if (!isPyodideReady || !pyodideRef.current) return;

    try {
      setError("");
      setWarning("");
      
      let contextObj = {};
      try {
        contextObj = JSON.parse(contextJson);
      } catch (e: any) {
        throw new Error("Invalid Context JSON: " + e.message);
      }

      const pyodide = pyodideRef.current;
      pyodide.globals.set("template_str", template);
      pyodide.globals.set("context_dict", pyodide.toPy(contextObj));
      
      const pyCode = `
import jinja2
import copy

def render_template(template_str, context_dict):
    try:
        def raise_exception(msg):
            raise Exception(msg)

        env = jinja2.Environment(keep_trailing_newline=True)
        env.globals['raise_exception'] = raise_exception
        
        tmpl = env.from_string(template_str)
        ctx = context_dict.to_py() if hasattr(context_dict, 'to_py') else context_dict
        
        warning_msgs = []
        max_retries = 3
        
        for attempt in range(max_retries):
            try:
                result = tmpl.render(**ctx)
                warning = " | ".join(warning_msgs) if warning_msgs else ""
                return {"success": True, "result": result, "warning": warning}
            except Exception as e:
                err_str = str(e).lower()
                modified = False
                
                # Fix multimodal array string concatenation
                if isinstance(e, TypeError) and ("concatenate" in err_str or "concat" in err_str):
                    for msg in ctx.get("messages", []):
                        if isinstance(msg.get("content"), list):
                            text_parts = [item.get("text", "") for item in msg["content"] if isinstance(item, dict) and "text" in item]
                            msg["content"] = "\\n".join(text_parts)
                            modified = True
                    if modified:
                        warning_msgs.append("Converted multimodal arrays to text")
                
                # Fix System role not supported (e.g. Gemma)
                elif "system role not supported" in err_str or "system message" in err_str:
                    msgs = ctx.get("messages", [])
                    if msgs and msgs[0].get("role") == "system":
                        sys_content = msgs[0].get("content", "")
                        if isinstance(sys_content, list):
                            sys_content = "\\n".join([item.get("text", "") for item in sys_content if isinstance(item, dict) and "text" in item])
                        ctx["messages"] = msgs[1:]
                        if ctx["messages"] and ctx["messages"][0].get("role") == "user":
                            old_content = ctx["messages"][0].get("content", "")
                            if isinstance(old_content, list):
                                old_content.insert(0, {"type": "text", "text": sys_content + "\\n\\n"})
                            else:
                                ctx["messages"][0]["content"] = f"{sys_content}\\n\\n{old_content}"
                        modified = True
                        warning_msgs.append("System role removed/merged to user")

                # Fix Conversation roles must alternate (e.g. Gemma)
                elif "alternate" in err_str:
                    msgs = ctx.get("messages", [])
                    new_msgs = []
                    for msg in msgs:
                        if not new_msgs:
                            new_msgs.append(msg)
                        elif new_msgs[-1]["role"] == msg.get("role"):
                            old_content = new_msgs[-1]["content"]
                            new_content = msg.get("content", "")
                            if isinstance(old_content, str) and isinstance(new_content, str):
                                new_msgs[-1]["content"] = old_content + "\\n\\n" + new_content
                            modified = True
                        else:
                            new_msgs.append(msg)
                    if modified:
                        ctx["messages"] = new_msgs
                        warning_msgs.append("Merged consecutive identical roles")

                if not modified:
                    raise e
                    
        return {"success": False, "error": "Max fallbacks reached. Last error: " + str(e)}
            
    except Exception as e:
        return {"success": False, "error": str(e)}

render_template(template_str, context_dict)
      `;
      
      const resDict = pyodide.runPython(pyCode);
      const resObj = resDict.toJs();
      
      if (resObj.get("success")) {
        setOutput(resObj.get("result"));
        setWarning(resObj.get("warning") || "");
      } else {
        setError("Jinja2 Error: " + resObj.get("error"));
        setWarning("");
      }
      
    } catch (e: any) {
      setError(e.message);
    }
  }, [template, contextJson, isPyodideReady]);

  const handleLoadTemplate = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selected = e.target.value;
    if (templateLibrary[selected]) {
      setTemplate(templateLibrary[selected]);
    }
  };

  const handleGenerateContext = () => {
    if (!isPyodideReady || !pyodideRef.current) return;
    try {
      const pyodide = pyodideRef.current;
      pyodide.globals.set("template_str", template);
      const pyCode = `
import jinja2
from jinja2 import meta
import json

def get_undeclared_variables(template_str):
    try:
        env = jinja2.Environment()
        ast = env.parse(template_str)
        variables = meta.find_undeclared_variables(ast)
        
        ctx = {}
        for v in variables:
            if v == 'messages':
                ctx[v] = [
                    {"role": "system", "content": "You are a helpful assistant."},
                    {"role": "user", "content": "Hello! How are you?"}
                ]
            elif v == 'tools' or v == 'custom_tools':
                ctx[v] = []
            elif v == 'add_generation_prompt' or v == 'add_vision_id':
                ctx[v] = True
            elif v == 'bos_token':
                ctx[v] = "<|begin_of_text|>"
            elif v == 'eos_token':
                ctx[v] = "<|end_of_text|>"
            elif v == 'raise_exception':
                pass # Function, skip
            else:
                ctx[v] = f"[{v}]"
        return {"success": True, "result": json.dumps(ctx, indent=2)}
    except Exception as e:
        return {"success": False, "error": str(e)}

get_undeclared_variables(template_str)
      `;
      const resDict = pyodide.runPython(pyCode);
      const resObj = resDict.toJs();
      
      if (resObj.get("success")) {
        let newCtxStr = resObj.get("result");
        try {
          const currentCtx = JSON.parse(contextJson);
          const newCtx = JSON.parse(newCtxStr);
          for (const key in newCtx) {
             if (currentCtx[key] !== undefined) {
                 newCtx[key] = currentCtx[key];
             }
          }
          newCtxStr = JSON.stringify(newCtx, null, 2);
        } catch(e) {}
        setContextJson(newCtxStr);
      } else {
        setError("Context Gen Error: " + resObj.get("error"));
      }
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className={`app-container theme-${theme}`}>
      <header className="header">
        <h1>RTJinja Viewer</h1>
        <div className="controls">
          <select onChange={handleLoadTemplate} className="theme-select">
            <option value="">-- Load Template --</option>
            {Object.keys(templateLibrary).map(key => (
              <option key={key} value={key}>{key}</option>
            ))}
          </select>
          <select 
            value={theme} 
            onChange={(e) => setTheme(e.target.value)} 
            className="theme-select"
          >
            <option value="vs-dark">Dark</option>
            <option value="light">Light</option>
            <option value="hc-black">High Contrast</option>
          </select>
          <div className="status">
            {isPyodideReady ? <span className="ready">Pyodide Ready</span> : <span className="loading">Loading Pyodide & Jinja2...</span>}
          </div>
        </div>
      </header>
      
      <main className="main-content">
        <div className="editor-pane">
          <div className="pane-header">Jinja Template</div>
          <Editor
            height="calc(100vh - 120px)"
            defaultLanguage="twig"
            value={template}
            onChange={(val) => setTemplate(val || "")}
            theme={theme}
            options={{ minimap: { enabled: false }, fontSize: 14 }}
          />
        </div>
        
        <div className="editor-pane">
          <div className="pane-header context-header">
            <span>Context (JSON)</span>
            <button onClick={handleGenerateContext} className="action-btn" disabled={!isPyodideReady}>
              Auto-Gen Context
            </button>
          </div>
          <Editor
            height="calc(100vh - 120px)"
            defaultLanguage="json"
            value={contextJson}
            onChange={(val) => setContextJson(val || "")}
            theme={theme}
            options={{ minimap: { enabled: false }, fontSize: 14 }}
          />
        </div>
        
        <div className="output-pane">
          <div className="pane-header">Rendered Output</div>
          {warning && (
            <div className="warning-message">
              ⚠️ {warning}
            </div>
          )}
          <div className="output-content">
            {error ? (
              <div className="error-message">{error}</div>
            ) : (
              <pre>{output}</pre>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}

export default App
