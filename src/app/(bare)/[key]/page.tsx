'use client';

import { useCursors, useMembers } from '@ably/spaces/react';
import { CaptureUpdateAction, Excalidraw, MainMenu } from '@excalidraw/excalidraw';
import type {
  NonDeletedExcalidrawElement,
  Ordered,
  OrderedExcalidrawElement,
} from '@excalidraw/excalidraw/element/types';
import { Collaborator, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { useFetcher } from '@juki-team/base-ui';
import { LiveMap, PathObject, Value } from 'ably/liveobjects';
import { Button, T } from 'components';
import { API } from 'config/constants';
import { consoleError, consoleInfo, consoleWarn, isStringJson } from 'helpers';
import {
  useAblyStore,
  useCallback,
  useEffect,
  useJukiNotification,
  useMemo,
  useRef,
  useRouterStore,
  useState,
  useTrackCursor,
  useUIStore,
  useUserStore,
} from 'hooks';
import { memo, RefObject } from 'react';
import { QueryParamKey } from 'types';

const SyncMembers = memo(function SyncMembersCmp({ excalidrawAPI }: { excalidrawAPI: ExcalidrawImperativeAPI | null }) {
  const { members } = useMembers();
  
  // useEffect(() => {
  //   const collaborators = new Map();
  //   const state = excalidrawAPI?.getAppState();
  //   const currentCollaborators = state?.collaborators as Map<string, Collaborator> || new Map();
  //   members.forEach((value) => {
  //     collaborators.set(value.clientId, {
  //       ...currentCollaborators.get(value.clientId),
  //       username: value.profileData?.username || '',
  //       avatarUrl: value.profileData?.avatar || '',
  //     });
  //   });
  //
  //   // console.info('updateScene cols', collaborators);
  //   excalidrawAPI?.updateScene({ collaborators: collaborators });
  // }, [ excalidrawAPI, members ]);
  
  const clientId = useUserStore(store => store.clientId);
  const cursorThrottleRef = useRef<NodeJS.Timeout>(null);
  const pendingCollaboratorsRef = useRef(new Map());
  
  useCursors((cursorUpdate) => {
    if (cursorUpdate.clientId === clientId) {
      // return;
    }
    const state = excalidrawAPI?.getAppState();
    const x = cursorUpdate.position.x;
    const y = cursorUpdate.position.y;
    
    pendingCollaboratorsRef.current = new Map();
    
    const currentCollaborators = state?.collaborators as Map<string, Collaborator> || new Map();
    
    members.forEach((value) => {
      const isCurrentUser = value.clientId === clientId;
      const pointer = { ...currentCollaborators.get(value.clientId)?.pointer, renderCursor: !isCurrentUser };
      if (value.clientId === cursorUpdate.clientId) {
        pointer.x = x;
        pointer.y = y;
      }
      pendingCollaboratorsRef.current.set(value.clientId, {
        username: value.profileData?.username || '',
        avatarUrl: value.profileData?.avatar || '',
        pointer,
        isCurrentUser,
      });
    });
    
    if (cursorThrottleRef.current) {
      return;
    }
    
    cursorThrottleRef.current = setTimeout(() => {
      // console.info('updateScene cols cur', pendingCollaboratorsRef.current);
      excalidrawAPI?.updateScene({ collaborators: pendingCollaboratorsRef.current });
      cursorThrottleRef.current = null;
    }, 200);
    
  });
  
  return null;
});

const getCachedElements = (data: Record<string, string> | undefined, lastVersions: RefObject<Map<string, number>>, elementsCacheRef: RefObject<Map<string, OrderedExcalidrawElement>>) => {
  let hasNewData = false;
  for (const [ , element ] of Object.entries(data || {})) {
    if (isStringJson(element)) {
      const elementParsed = JSON.parse(element);
      if (lastVersions.current.get(elementParsed.id) !== elementParsed.version) {
        hasNewData = true;
      }
      if ((lastVersions.current.get(elementParsed.id) || 0) <= elementParsed.version) {
        elementsCacheRef.current.set(elementParsed.id, elementParsed);
        lastVersions.current.set(elementParsed.id, elementParsed.version);
      }
    }
  }
  return hasNewData;
};

const syncElements = (elements: readonly Ordered<NonDeletedExcalidrawElement>[], lastVersions: RefObject<Map<string, number>>, elementsCacheRef: RefObject<Map<string, OrderedExcalidrawElement>>) => {
  for (const element of elements) {
    elementsCacheRef.current.set(element.id, element);
    lastVersions.current.set(element.id, element.version);
  }
};

const useObject = (roomKey: string, excalidrawAPI: ExcalidrawImperativeAPI | null) => {
  
  const realtimeClient = useAblyStore(store => store.realtimeClient);
  const channel = useMemo(() => realtimeClient?.channels.get('room:' + roomKey, { modes: [ 'OBJECT_SUBSCRIBE', 'OBJECT_PUBLISH' ] }), [ realtimeClient, roomKey ]);
  const [ liveObject, setLiveObject ] = useState<PathObject<LiveMap<Record<string, Value>>> | null>(null);
  const [ syncing ] = useState(false);
  const [ starting, setStarting ] = useState(true);
  
  useEffect(() => {
    const fn = async () => {
      if (channel) {
        try {
          const liveObject = await channel.object.get();
          setLiveObject(liveObject);
        } catch (error) {
          consoleError('Error on getting object', error);
        }
      }
    };
    void fn();
  }, [ channel ]);
  
  useEffect(() => {
    const fn = async () => {
      try {
        if (liveObject) {
          if (!liveObject.get('elements').compact()) {
            consoleInfo('set Elements');
            await liveObject.set('elements', LiveMap.create({}));
          }
        }
      } catch (error) {
        consoleWarn('Error on creating elements on live object', error);
      }
    };
    void fn();
  }, [ liveObject ]);
  
  const lastVersionsRef = useRef(new Map());
  const elementsCacheRef = useRef<Map<string, OrderedExcalidrawElement>>(new Map());
  
  useEffect(() => {
    const elementsObject = liveObject?.get('elements');
    if (elementsObject && excalidrawAPI) {
      setTimeout(() => {
        try {
          getCachedElements(elementsObject.compact(), lastVersionsRef, elementsCacheRef);
          const elements = structuredClone(Array.from(elementsCacheRef.current.values()));
          excalidrawAPI.updateScene({
            appState: {},
            elements,
            captureUpdate: CaptureUpdateAction.NEVER,
          });
          syncElements(excalidrawAPI?.getSceneElements() ?? [], lastVersionsRef, elementsCacheRef);
          setStarting(false);
        } catch (err) {
          consoleError('Failed to init Excalidraw data:', err);
        }
      }, 2000);
    }
  }, [ excalidrawAPI, lastVersionsRef, liveObject ]);
  
  const throttleTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  useEffect(() => {
    
    const elementsObject = liveObject?.get('elements');
    if (elementsObject) {
      const { unsubscribe } = elementsObject.subscribe(() => {
        
        if (throttleTimeoutRef.current) {
          return;
        }
        
        throttleTimeoutRef.current = setTimeout((elementsObject, excalidrawAPI, lastVersionsRef, elementsCacheRef) => {
          
          if (getCachedElements(elementsObject.compact(), lastVersionsRef, elementsCacheRef)) {
            const elements = structuredClone(Array.from(elementsCacheRef.current.values()));
            excalidrawAPI?.updateScene({
              appState: {},
              elements,
              captureUpdate: CaptureUpdateAction.NEVER,
            });
            syncElements(excalidrawAPI?.getSceneElements() ?? [], lastVersionsRef, elementsCacheRef);
          }
          throttleTimeoutRef.current = null;
        }, 400, elementsObject, excalidrawAPI, lastVersionsRef, elementsCacheRef);
        
      });
      return () => {
        unsubscribe();
        if (throttleTimeoutRef.current) {
          clearTimeout(throttleTimeoutRef.current);
        }
      };
    }
  }, [ excalidrawAPI, lastVersionsRef, liveObject ]);
  
  const stateRef = useRef<{
    publishQueue: Map<string, OrderedExcalidrawElement>,
    isPublishing: boolean
  }>({
    publishQueue: new Map(),
    isPublishing: false,
  });
  useEffect(() => {
    
    const flushQueue = async () => {
      try {
        // setSyncing(stateRef.current.publishQueue.size > 0);
        if (stateRef.current.isPublishing || stateRef.current.publishQueue.size === 0) {
          return;
        }
        stateRef.current.isPublishing = true;
        
        const batchMap = new Map();
        const keysToDelete = [];
        
        for (const [ id, element ] of stateRef.current.publishQueue) {
          if (batchMap.size >= 32) {
            break;
          }
          if ((batchMap.get(id)?.version || 0) < element.version) {
            batchMap.set(id, element);
          }
          keysToDelete.push(id);
        }
        
        keysToDelete.forEach(id => stateRef.current.publishQueue.delete(id));
        
        await liveObject?.get('elements').batch((ctx) => {
          batchMap.forEach((element, id) => {
            try {
              ctx.set(id, JSON.stringify(element));
            } catch (error) {
              consoleError('error on set', error);
            }
          });
        });
        
      } catch (error) {
        consoleWarn('Error on flushQueue', error);
      } finally {
        stateRef.current.isPublishing = false;
      }
    };
    
    const interval = setInterval(flushQueue, 200);
    
    return () => {
      clearInterval(interval);
    };
  }, [ channel, liveObject ]);
  
  return {
    syncing,
    starting,
    liveObject,
    onChangeElement: useCallback((element: OrderedExcalidrawElement) => {
      stateRef.current.publishQueue.set(element.id, element);
    }, []),
    lastVersionsRef,
    elementsCacheRef,
  };
};

const LOCAL_STORAGE_KEY = (key: string) => 'jk-excalidraw-data/' + key;

export default function ExcalidrawButton() {
  
  const [ excalidrawAPI, setExcalidrawAPI ] = useState<ExcalidrawImperativeAPI | null>(null);
  const positionRef = useRef({ x: 0, y: 0, zoom: 0 });
  const { addWarningNotification } = useJukiNotification();
  
  useTrackCursor(positionRef);
  const { Link } = useUIStore(store => store.components);
  const params = useRouterStore(store => store.routeParams);
  const pushRoute = useRouterStore(store => store.pushRoute);
  const excalidrawKey = params.key as string;
  const searchParams = useRouterStore(store => store.searchParams);
  const setSearchParams = useRouterStore(store => store.setSearchParams);
  const roomKey = searchParams.get(QueryParamKey.ROOM);
  
  const { isLoading, data, error } = useFetcher(API.EXCALIDRAW.DATA(excalidrawKey));
  
  useEffect(() => {
    if (!isLoading && (error || !data?.success)) {
      addWarningNotification(<T>excalidraw not found</T>);
      pushRoute('/');
    }
  }, [ addWarningNotification, data, error, isLoading, pushRoute ]);
  
  const {
    starting,
    syncing,
    liveObject,
    onChangeElement,
    lastVersionsRef,
    elementsCacheRef,
  } = useObject(roomKey || excalidrawKey, excalidrawAPI);
  
  useEffect(() => {
    if (!roomKey && excalidrawKey) {
      setSearchParams({ name: QueryParamKey.ROOM, value: excalidrawKey });
    }
  }, [ excalidrawKey, roomKey, setSearchParams ]);
  const [ excalidrawData, setExcalidrawData ] = useState({ appState: {} });
  useEffect(() => {
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY(excalidrawKey));
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        setExcalidrawData({
          appState: {
            ...parsed?.appState,
            collaborators: undefined,
          },
        });
      } catch (err) {
        console.error('Failed to parse Excalidraw data:', err);
      }
    }
  }, [ excalidrawAPI, excalidrawKey ]);
  
  if (!liveObject) {
    return null;
  }
  
  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        zIndex: 'var(--zi-excalidraw)',
      }}
    >
      {(starting || syncing || isLoading) && (
        <div className="jk-overlay-backdrop jk-br-ie jk-overlay jk-row extend">
          <div className="jk-row" style={{ alignItems: 'baseline' }}>
            <T className="tt-se">{isLoading ? 'loading' : starting ? 'starting' : 'syncing'}</T>&nbsp;
            <div className="dot-flashing" />
          </div>
        </div>
      )}
      <SyncMembers excalidrawAPI={excalidrawAPI} />
      <Excalidraw
        isCollaborating={true}
        initialData={excalidrawData}
        excalidrawAPI={(api) => setExcalidrawAPI(api)}
        onChange={(elements, appState) => {
          positionRef.current.x = -appState.scrollX;
          positionRef.current.y = -appState.scrollY;
          positionRef.current.zoom = appState.zoom.value;
          const data = { appState };
          localStorage.setItem(LOCAL_STORAGE_KEY(excalidrawKey), JSON.stringify(data));
          if (appState.cursorButton === 'up') {
            structuredClone(elements).forEach((element) => {
              const prevVersion = lastVersionsRef.current.get(element.id);
              if (element.version > (prevVersion || 0)) {
                lastVersionsRef.current.set(element.id, element.version);
                elementsCacheRef.current.set(element.id, element);
                onChangeElement(element);
              }
            });
          }
        }}
        renderTopRightUI={() => {
          return (
            <div className="jk-row gap" style={{ marginRight: 16 }}>
              <Link href="/">
                <Button size="tiny">
                  <T className="tt-se">exit</T>
                </Button>
              </Link>
            </div>
          );
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.ToggleTheme />
        </MainMenu>
      </Excalidraw>
    </div>
  );
}
