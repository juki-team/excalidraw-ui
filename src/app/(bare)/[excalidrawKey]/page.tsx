import { TwoContentLayout } from 'components';
import { jukiApiManager } from 'config';
import { get, oneTab } from 'helpers';
import { ContentResponseType } from 'types';
import { ExcalidrawNotFoundCard } from './ExcalidrawNotFoundCard';
import { ExcalidrawViewPage } from './ExcalidrawViewPage';

type Props = {
  params: Promise<{ excalidrawKey: string }>
}

export const dynamic = 'force-dynamic';

export default async function ProblemViewPage({ params }: Props) {
  
  const excalidrawKey = (await params).excalidrawKey;
  
  const excalidrawResponse = await get<ContentResponseType<{
    name: string
  }>>(jukiApiManager.API_V2.excalidraw.getData({ params: { key: excalidrawKey } }).url);
  
  if (excalidrawResponse.success) {
    return (
      <ExcalidrawViewPage excalidrawKey={excalidrawKey} />
    );
  }
  
  return <TwoContentLayout tabs={oneTab(<ExcalidrawNotFoundCard />)} />;
};
