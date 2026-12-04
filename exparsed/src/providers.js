// One address and one header builder per provider. OCR, model lists, judgments and chat all
// call these, so a key, version or header change is made once.
var ANTHROPIC="https://api.anthropic.com";
var ANTHROPIC_VERSION="2023-06-01";
// Anthropic requires this opt-in header for browser-side calls to bypass CORS.
// Its presence is why this file can call the API directly instead of needing a backend.
function anthropicHeaders(key){
  return {
    'Content-Type':'application/json',
    'x-api-key':key,
    'anthropic-version':ANTHROPIC_VERSION,
    'anthropic-dangerous-direct-browser-access':'true'
  };
}
var OPENROUTER="https://openrouter.ai";
function openrouterHeaders(key){
  return { 'Content-Type':'application/json', 'Authorization':'Bearer '+key, 'X-Title':'exparsed' };
}
