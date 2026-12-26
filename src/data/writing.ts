import { getCollection } from 'astro:content';

export interface Writing {
  readonly title: string;
  readonly date: Date;
  readonly href: string;
}

const PAPERS: readonly Writing[] = [
  {
    title: 'Paper: PageCleave, Multilingual Page Stream Segmentation with 1.3 MB of Boosted Trees',
    date: new Date('2026-12-26'),
    href: '/pagecleave/paper/',
  },
];

/** Blog posts and papers, newest first */
export async function getWriting(): Promise<Writing[]> {
  const posts = (await getCollection('blog')).map(({ data }) => ({
    title: data.title,
    date: data.date,
    href: `/${data.slug}/`,
  }));
  return [...posts, ...PAPERS].sort((a, b) => b.date.valueOf() - a.date.valueOf());
}
