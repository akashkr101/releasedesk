export type Environment = 'development' | 'test' | 'production';
export type Release = {
  id: number;
  title: string;
  commit: string;
  author: string;
  environment: Environment;
  status: 'Passed' | 'Running' | 'Approval needed';
  duration: string;
  time: string;
};

export const releases: Release[] = [
  { id: 248, title: 'Improve deployment visibility', commit: 'a7c92e1', author: 'Alex Morgan', environment: 'development', status: 'Passed', duration: '3m 42s', time: '12 minutes ago' },
  { id: 247, title: 'Improve deployment visibility', commit: 'a7c92e1', author: 'Alex Morgan', environment: 'test', status: 'Passed', duration: '5m 18s', time: '18 minutes ago' },
  { id: 246, title: 'Release v1.4.0', commit: 'a7c92e1', author: 'Sam Chen', environment: 'production', status: 'Approval needed', duration: '--', time: '24 minutes ago' },
  { id: 245, title: 'Update navigation accessibility', commit: '9bf421a', author: 'Jordan Lee', environment: 'development', status: 'Running', duration: '1m 06s', time: '32 minutes ago' },
  { id: 244, title: 'Release v1.3.9', commit: '2de781f', author: 'Sam Chen', environment: 'production', status: 'Passed', duration: '4m 56s', time: '2 hours ago' },
];

export function filterReleases(items: Release[], environment: Environment | 'all', query: string): Release[] {
  const search = query.trim().toLowerCase();
  return items.filter((release) =>
    (environment === 'all' || release.environment === environment) &&
    `${release.title} ${release.commit} ${release.author} ${release.id}`.toLowerCase().includes(search),
  );
}