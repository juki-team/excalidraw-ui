'use client';

import { useCursors, useMembers } from '@ably/spaces/react';
import { CaptureUpdateAction, Excalidraw, MainMenu, restoreElements } from '@excalidraw/excalidraw';
import type {
  NonDeletedExcalidrawElement,
  Ordered,
  OrderedExcalidrawElement,
} from '@excalidraw/excalidraw/element/types';
import { Collaborator, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { LiveMap, PathObject, Value } from 'ably/liveobjects';
import { Button, T } from 'components';
import { consoleError, consoleInfo, consoleWarn, isStringJson } from 'helpers';
import {
  useAblyStore,
  useCallback,
  useEffect,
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
    }, 100);
    
  });
  
  return null;
});

const getElementKey = (element: OrderedExcalidrawElement) => {
  return `${element.version}:${element.versionNonce}-${element.isDeleted}`;
  if (element.type === 'freedraw') {
    return JSON.stringify({
      version: element.version,
      points: element.points,
      lastCommittedPoint: element.lastCommittedPoint,
      isDeleted: element.isDeleted,
    });
  }
  return JSON.stringify({ version: element.version, isDeleted: element.isDeleted });
};

const getCachedElements = (data: Record<string, string> | undefined, lastVersions: RefObject<Map<string, string>>, elementsCacheRef: RefObject<Map<string, OrderedExcalidrawElement>>) => {
  
  const elementsRecovered = [];
  for (const [ , element ] of Object.entries(data || {})) {
    if (isStringJson(element)) {
      const elementParsed = JSON.parse(element);
      elementsRecovered.push(elementParsed);
    }
  }
  
  const elements = restoreElements(elementsRecovered, null);
  
  let hasNewData = false;
  for (const element of elements) {
    // if (lastVersions.current.get(elementParsed.id) !== elementParsed.version) {
    //   hasNewData = true;
    // }
    if (lastVersions.current.get(element.id) !== getElementKey(element)) {
      elementsCacheRef.current.set(element.id, element);
      lastVersions.current.set(element.id, getElementKey(element));
      hasNewData = true;
    }
  }
  
  return { hasNewData, elements };
};

const syncElements = (elements: readonly Ordered<NonDeletedExcalidrawElement>[], lastVersions: RefObject<Map<string, string>>, elementsCacheRef: RefObject<Map<string, OrderedExcalidrawElement>>) => {
  for (const element of elements) {
    elementsCacheRef.current.set(element.id, element);
    lastVersions.current.set(element.id, getElementKey(element));
  }
};

const delay = 200;

const useObject = (roomKey: string, excalidrawAPI: ExcalidrawImperativeAPI | null, onChangeDebounceTimeoutRef: RefObject<NodeJS.Timeout | null>) => {
  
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
          const { elements } = getCachedElements(elementsObject.compact(), lastVersionsRef, elementsCacheRef);
          excalidrawAPI.updateScene({
            appState: {},
            elements,
            captureUpdate: CaptureUpdateAction.NEVER,
          });
          // syncElements(excalidrawAPI.getSceneElements() ?? [], lastVersionsRef, elementsCacheRef);
          setStarting(false);
        } catch (err) {
          consoleError('Failed to init Excalidraw data:', err);
        }
      }, 2000);
    }
  }, [ excalidrawAPI, lastVersionsRef, liveObject ]);
  
  const updatesDebounceTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  useEffect(() => {
    
    const elementsObject = liveObject?.get('elements');
    if (elementsObject && excalidrawAPI) {
      const { unsubscribe } = elementsObject.subscribe(() => {
        
        if (updatesDebounceTimeoutRef.current) {
          clearTimeout(updatesDebounceTimeoutRef.current);
        }
        
        const processUpdates = () => {
          if (onChangeDebounceTimeoutRef.current) {
            updatesDebounceTimeoutRef.current = setTimeout(processUpdates, delay);
            return;
          }
          const {
            hasNewData,
            elements,
          } = getCachedElements(elementsObject.compact(), lastVersionsRef, elementsCacheRef);
          if (hasNewData) {
            excalidrawAPI.updateScene({
              appState: {},
              elements,
              captureUpdate: CaptureUpdateAction.NEVER,
            });
            // syncElements(excalidrawAPI.getSceneElements() ?? [], lastVersionsRef, elementsCacheRef);
          }
          updatesDebounceTimeoutRef.current = null;
        };
        
        updatesDebounceTimeoutRef.current = setTimeout(processUpdates, delay);
      });
      
      return () => {
        unsubscribe();
        if (updatesDebounceTimeoutRef.current) {
          clearTimeout(updatesDebounceTimeoutRef.current);
        }
      };
    }
  }, [ excalidrawAPI, lastVersionsRef, liveObject, onChangeDebounceTimeoutRef ]);
  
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
    onChangeElements: useCallback((elements: OrderedExcalidrawElement[]) => {
      for (const element of elements) {
        stateRef.current.publishQueue.set(element.id, element);
      }
    }, []),
    lastVersionsRef,
    elementsCacheRef,
  };
};

const LOCAL_STORAGE_KEY = (key: string) => 'jk-excalidraw-data/' + key;

export function ExcalidrawViewPage({ excalidrawKey }: { excalidrawKey: string }) {
  
  const [ excalidrawAPI, setExcalidrawAPI ] = useState<ExcalidrawImperativeAPI | null>(null);
  const positionRef = useRef({ x: 0, y: 0, zoom: 0 });
  
  useTrackCursor(positionRef);
  const { Link } = useUIStore(store => store.components);
  const searchParams = useRouterStore(store => store.searchParams);
  const setSearchParams = useRouterStore(store => store.setSearchParams);
  const roomKey = searchParams.get(QueryParamKey.ROOM);
  const onChangeDebounceTimeoutRef = useRef<NodeJS.Timeout>(null);
  const {
    starting,
    syncing,
    liveObject,
    onChangeElements,
    lastVersionsRef,
    elementsCacheRef,
  } = useObject(excalidrawKey, excalidrawAPI, onChangeDebounceTimeoutRef);
  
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
      {(starting || syncing) && (
        <div className="jk-overlay-backdrop jk-br-ie jk-overlay jk-row extend">
          <div className="jk-row" style={{ alignItems: 'baseline' }}>
            <T className="tt-se">{starting ? 'starting' : 'syncing'}</T>&nbsp;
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
          const isFinishedAction = appState.cursorButton === 'up';
          
          if (onChangeDebounceTimeoutRef.current) {
            clearTimeout(onChangeDebounceTimeoutRef.current);
          }
          
          const processElements = () => {
            const changedElements: OrderedExcalidrawElement[] = [];
            structuredClone(elements).forEach((element) => {
              const prevVersion = lastVersionsRef.current.get(element.id);
              if (getElementKey(element) !== prevVersion) {
                lastVersionsRef.current.set(element.id, getElementKey(element));
                elementsCacheRef.current.set(element.id, element);
                changedElements.push(element);
              }
            });
            if (changedElements.length) {
              onChangeElements(changedElements);
            }
            onChangeDebounceTimeoutRef.current = null;
          };
          
          if (isFinishedAction) {
            onChangeDebounceTimeoutRef.current = setTimeout(processElements, delay);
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
