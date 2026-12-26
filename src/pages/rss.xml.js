import rss from '@astrojs/rss';
import { SITE } from '../data/site';
import { getWriting } from '../data/writing';

export async function GET(context) {
  const posts = await getWriting();
  return rss({
    title: 'Arbaz Siddiqui',
    description: SITE.description,
    site: context.site,
    items: posts.map(({ title, date, href }) => ({ title, pubDate: date, link: href })),
  });
}
