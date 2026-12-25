import hljs from 'highlight.js/lib/common';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import http from 'highlight.js/lib/languages/http';
import nginx from 'highlight.js/lib/languages/nginx';
import powershell from 'highlight.js/lib/languages/powershell';

// 完整的 highlight.js 含 190 多种语言（约占主包三分之一）；
// 这里只用常用语言包，并补充调试场景常见的几种。未收录的语言按纯文本显示。
hljs.registerLanguage('dockerfile', dockerfile);
hljs.registerLanguage('http', http);
hljs.registerLanguage('nginx', nginx);
hljs.registerLanguage('powershell', powershell);

export default hljs;
