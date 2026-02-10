import { TwoContentLayout } from 'components';
import { jukiApiManager } from 'config';
import { DEFAULT_METADATA } from 'config/constants';
import { get, oneTab } from 'helpers';
import { type Metadata } from 'next';
import { ContentResponseType, MetadataResponseDTO } from 'types';
import { ExcalidrawNotFoundCard } from './ExcalidrawNotFoundCard';
import { ExcalidrawViewPage } from './ExcalidrawViewPage';

type Props = {
  params: Promise<{ excalidrawKey: string }>
}

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  
  const excalidrawKey = (await params).excalidrawKey;
  
  const result = await get<ContentResponseType<MetadataResponseDTO>>(jukiApiManager.API_V2.excalidraw.getMetadata({ params: { key: excalidrawKey } }).url);
  
  const { title, description } = result?.success ? result.content : { title: '', description: '' };
  
  return {
    ...DEFAULT_METADATA,
    title,
    description,
    openGraph: {
      ...DEFAULT_METADATA.openGraph,
      title,
      description,
      // images: [
      //   {
      //     url: cover,
      //     width: 400,
      //     height: 210,
      //   },
      // ],
    },
    twitter: {
      ...DEFAULT_METADATA.twitter,
      title,
      description,
    },
  };
}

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
