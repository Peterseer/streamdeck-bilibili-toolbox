// Only loaded into the test child, never bundled or shipped in the plugin.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
globalThis.fetch = async input => {
  const url = new URL(input);
  if(url.hostname==='api.bilibili.com' && url.pathname==='/x/relation/stat') return Response.json({code:0,data:{follower:123456}});
  if(url.hostname==='api.bilibili.com' && url.pathname==='/x/web-interface/card') return Response.json({code:0,data:{card:{mid:url.searchParams.get('mid'),name:'测试账号',face:'https://i0.hdslb.com/bfs/face/test.png'}}});
  if(url.hostname==='i0.hdslb.com') return new Response(Buffer.from(PNG,'base64'),{headers:{'content-type':'image/png'}});
  throw Error('Unexpected network access in test');
};
