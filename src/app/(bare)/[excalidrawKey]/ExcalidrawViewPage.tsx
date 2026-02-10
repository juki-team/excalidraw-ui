'use client';

import { useCursors, useMembers } from '@ably/spaces/react';
import { CaptureUpdateAction, Excalidraw, MainMenu, restoreElements } from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { Collaborator, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { CopyToClipboard } from '@juki-team/base-ui';
import { LiveMap, PathObject, Value } from 'ably/liveobjects';
import { Button, T } from 'components';
import { consoleError, consoleInfo, consoleWarn, isStringJson } from 'helpers';
import {
  useAblyStore,
  useCallback,
  useEffect,
  useI18nStore,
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
  
  const clientId = useUserStore(store => store.clientId);
  const cursorThrottleRef = useRef<NodeJS.Timeout | null>(null);
  const latestCursorUpdateRef = useRef<{ clientId: string; position: { x: number; y: number } } | null>(null);
  
  useEffect(() => {
    return () => {
      if (cursorThrottleRef.current) {
        clearTimeout(cursorThrottleRef.current);
      }
    };
  }, []);
  
  useCursors((cursorUpdate) => {
    latestCursorUpdateRef.current = cursorUpdate;
    
    if (cursorThrottleRef.current) {
      return;
    }
    
    const processCursor = () => {
      const update = latestCursorUpdateRef.current;
      if (!update) return;
      
      const state = excalidrawAPI?.getAppState();
      const x = update.position.x;
      const y = update.position.y;
      
      const currentCollaborators = state?.collaborators as Map<string, Collaborator> || new Map();
      const updatedCollaborators = new Map();
      
      members.forEach((value) => {
        const isCurrentUser = value.clientId === clientId;
        const pointer = { ...currentCollaborators.get(value.clientId)?.pointer, renderCursor: !isCurrentUser };
        if (value.clientId === update.clientId) {
          pointer.x = x;
          pointer.y = y;
        }
        updatedCollaborators.set(value.clientId, {
          username: value.profileData?.username || '',
          avatarUrl: value.profileData?.avatar || '',
          pointer,
          isCurrentUser,
        });
      });
      
      excalidrawAPI?.updateScene({ collaborators: updatedCollaborators });
      cursorThrottleRef.current = null;
    };
    
    cursorThrottleRef.current = setTimeout(processCursor, 80);
  });
  
  return null;
});

const getElementKey = (element: OrderedExcalidrawElement) => {
  return `${element.version}:${element.versionNonce}-${element.isDeleted}`;
};

// const MAX_CACHE_SIZE = 10000;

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
    if (lastVersions.current.get(element.id) !== getElementKey(element)) {
      elementsCacheRef.current.set(element.id, element);
      lastVersions.current.set(element.id, getElementKey(element));
      hasNewData = true;
    }
  }
  
  // if (elementsCacheRef.current.size > MAX_CACHE_SIZE) {
  //   const entriesToDelete = elementsCacheRef.current.size - MAX_CACHE_SIZE;
  //   const keysIterator = elementsCacheRef.current.keys();
  //   for (let i = 0; i < entriesToDelete; i++) {
  //     const key = keysIterator.next().value;
  //     if (key) {
  //       elementsCacheRef.current.delete(key);
  //       lastVersions.current.delete(key);
  //     }
  //   }
  // }
  
  return { hasNewData, elements };
};

const delay = 200;

const useObject = (roomKey: string, excalidrawAPI: ExcalidrawImperativeAPI | null, onChangeDebounceTimeoutRef: RefObject<NodeJS.Timeout | null>) => {
  
  const realtimeClient = useAblyStore(store => store.realtimeClient);
  const channel = useMemo(() => realtimeClient?.channels.get('room:' + roomKey, { modes: [ 'OBJECT_SUBSCRIBE', 'OBJECT_PUBLISH' ] }), [ realtimeClient, roomKey ]);
  const [ liveObject, setLiveObject ] = useState<PathObject<LiveMap<Record<string, Value>>> | null>(null);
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
  const initTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  useEffect(() => {
    const elementsObject = liveObject?.get('elements');
    if (elementsObject && excalidrawAPI) {
      initTimeoutRef.current = setTimeout(() => {
        try {
          const { elements } = getCachedElements(elementsObject.compact(), lastVersionsRef, elementsCacheRef);
          excalidrawAPI.updateScene({
            appState: {},
            elements,
            captureUpdate: CaptureUpdateAction.NEVER,
          });
          setStarting(false);
        } catch (err) {
          consoleError('Failed to init Excalidraw data:', err);
        }
      }, 2000);
    }
    
    return () => {
      if (initTimeoutRef.current) {
        clearTimeout(initTimeoutRef.current);
      }
    };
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
  const t = useI18nStore(store => store.i18n.t);
  const roomKey = searchParams.get(QueryParamKey.ROOM);
  const onChangeDebounceTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const {
    starting,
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
        consoleError('Failed to parse Excalidraw data:', err);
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
      {starting && (
        <div className="jk-overlay-backdrop jk-br-ie jk-overlay jk-row extend">
          <div className="jk-row" style={{ alignItems: 'baseline' }}>
            <T className="tt-se">starting</T>&nbsp;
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
          try {
            localStorage.setItem(LOCAL_STORAGE_KEY(excalidrawKey), JSON.stringify(data));
          } catch (err) {
            consoleError('Failed to save to localStorage:', err);
          }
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
            <div className="jk-row gap nowrap" style={{ marginRight: 16 }}>
              <CopyToClipboard
                text={`${window.location.origin}/${excalidrawKey}`}
                tooltipContent={t('copy link and share')}
              />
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
