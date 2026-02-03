'use client';

import { Button, ButtonLoader, Input, LoginIcon, LogoutIcon, T, UserChip } from 'components';
import { API } from 'config/constants';
import { authorizedRequest, cleanRequest, openNewTab } from 'helpers';
import { useJukiNotification, useJukiUser, useRouterStore, useUIStore, useUserStore } from 'hooks';
import { useState } from 'react';
import { ContentResponseType, HTTPMethod, QueryParamKey, Status } from 'types';

export default function Page() {
  
  const setSearchParams = useRouterStore(state => state.setSearchParams);
  const { isLogged, imageUrl, nickname, company } = useUserStore(store => store.user);
  const [ name, setName ] = useState('');
  const [ excalidrawKey, setExcalidrawKey ] = useState('');
  const { Link } = useUIStore(store => store.components);
  const { notifyResponse } = useJukiNotification();
  const { logout } = useJukiUser();
  
  return (
    <div className="jk-col extend center gap">
      <div className="jk-col gap">
        {isLogged ? (
          <>
            <T className="tt-se">you are logged in as</T>
            <UserChip imageUrl={imageUrl} nickname={nickname} companyKey={company.key} />
            <ButtonLoader
              size="tiny"
              onClick={(setLoader) => logout({ setLoader })}
              type="light"
              icon={<LogoutIcon />}
            >
              <T className="ws-np tt-se">sign out</T>
            </ButtonLoader>
          </>
        ) : (
          <Button
            onClick={() => setSearchParams({ name: QueryParamKey.SIGN_IN, value: 'true' })}
            icon={<LoginIcon />}
            expand
          >
            <T className="ws-np tt-se">sign in</T>
          </Button>
        )}
      </div>
      <div className="jk-col gap jk-pg jk-br-ie bc-we">
        {isLogged ? (
          <>
            <T className="tt-se">create a new excalidraw</T>
            <Input
              label={<T className="tt-se">name</T>}
              value={name}
              onChange={setName}
            />
            <ButtonLoader
              onClick={async (setLoaderStatus) => {
                setLoaderStatus(Status.LOADING);
                const response = cleanRequest<ContentResponseType<{ key: string }>>(await authorizedRequest(
                  API.EXCALIDRAW.CREATE(),
                  {
                    method: HTTPMethod.POST,
                    body: JSON.stringify({ name }),
                  },
                ));
                if (notifyResponse(response, setLoaderStatus)) {
                  openNewTab(`/${response.content.key}`);
                }
              }}
            >
              <T className="tt-se">create</T>
            </ButtonLoader>
            <div className="jk-divider"><T className="tt-ue">or</T></div>
            <T className="tt-se">join an excalidraw</T>
            <Input
              label={<T className="tt-se">key</T>}
              value={excalidrawKey}
              onChange={setExcalidrawKey}
            />
            <Link href={`/${excalidrawKey}`} target="_blank" rel="noopener noreferrer">
              <Button>
                <T className="tt-se">join</T>
              </Button>
            </Link>
          </>
        ) : (
          <>
            <T className="tt-se">to create or access an excalidraw, you must first log in</T>
          </>
        )}
      </div>
    
    </div>
  );
}
