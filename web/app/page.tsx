import { lessonMetas } from '../lib/content';
import Dashboard from '../components/Dashboard';

export default function Home() {
  return <Dashboard lessons={lessonMetas()} />;
}
