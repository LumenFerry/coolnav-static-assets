(() => {
  'use strict';
  if (!/^\/home\/?$/.test(location.pathname)) return;
  const url = new URL(location.href);
  const target = ({ movies: '/movies/', adult: '/adult/', offers: '/offers/', tools: '/discover/' })[url.searchParams.get('section') || ''];
  if (!target) return;
  url.searchParams.delete('section');
  const query = url.searchParams.toString();
  location.replace(`${target}${query ? `?${query}` : ''}${url.hash}`);
})();
