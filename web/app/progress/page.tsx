import { lessonMetas } from '../../lib/content';
import ProgressPage from '../../components/ProgressPage';

export const metadata = { title: 'Your progress · Beyond the Frontend' };
export default function Page() { return <ProgressPage lessons={lessonMetas()} />; }
