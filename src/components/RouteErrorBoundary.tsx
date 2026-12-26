import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { isDynamicImportError } from '../core/runtime/chunkRecovery';
import { PageIntro } from './PageIntro';
import { PhaseNotice } from './PhaseNotice';

export function RouteErrorBoundary() {
  const error = useRouteError();
  const isChunkError = isDynamicImportError(error);
  const detail = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : undefined;

  return (
    <div className="pageWidth innerPage">
      <PageIntro
        eyebrow={isChunkError ? '版本更新提示' : '页面异常'}
        title={isChunkError ? '站点已更新，请刷新加载最新版本' : '当前页面加载遇到异常'}
        description={
          isChunkError
            ? '检测到当前页面仍停留在较早部署版本，部分按需加载的页面分块已随新版本替换。刷新即可同步最新资源，本地收藏与排盘记录不会丢失。'
            : '页面渲染或模块加载过程中出现意外中断，你可以刷新当前页面或返回起名首页重试。'
        }
        aside={<span className="phaseTag">{isChunkError ? '资源已更新' : '可恢复'}</span>}
      />
      <PhaseNotice
        eyebrow="恢复方式"
        title="点击下方按钮重新加载即可"
        description={
          isChunkError
            ? '若刚断网或处于弱网环境，请确认网络恢复后再点击刷新。'
            : detail
              ? `异常摘要：${detail}`
              : '你的本地记录保存在当前浏览器中，不会因刷新页面而清除。'
        }
      />
      <div className="pageActions">
        <button
          className="primaryButton"
          onClick={() => window.location.reload()}
          type="button"
        >
          刷新页面
        </button>
        <a className="secondaryButton" href="./">
          返回起名首页
        </a>
      </div>
    </div>
  );
}
