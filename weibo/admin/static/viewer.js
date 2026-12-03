/* 内容结果仅手动刷新，管理台轮询不会替换正在阅读的内容。 */
let viewerJob, viewerQuery={}, pageCursors=[null], pageIndex=0, nextCursor=null;
let listVersion=0, detailVersion=0, gallery=[], galleryIndex=0, galleryPost;
const imageURL=(id,seq,extra={})=>'/api/image?'+new URLSearchParams({job:viewerJob,id,seq,...extra});
async function viewerAPI(path, params){try{return await api(path+'?'+new URLSearchParams(params));}catch(e){if($('#login').hidden===false){$('#post-dialog').close();$('#image-dialog').close();}throw e;}}
async function openViewer(id){viewerJob=id;listVersion++;detailVersion++;$('#post-dialog').close();$('#image-dialog').close();$('#viewer').hidden=false;$('#viewer-filter').reset();const job=state.jobs.find(j=>j.id===id);$('#viewer-title').textContent='内容查看';$('#viewer-description').textContent='任务关键词：'+job.config.keywords.split('\n').join(' / ')+' · 结果仅在搜索或刷新时更新';await resetViewer();$('#viewer').scrollIntoView({behavior:'smooth'});}
function collectFilters(){const form=new FormData($('#viewer-filter'));viewerQuery=Object.fromEntries(form);viewerQuery.images=form.has('images')?'1':'0';}
async function resetViewer(){collectFilters();pageCursors=[null];pageIndex=0;await loadPosts();}
async function loadPosts(){const version=++listVersion;$('#viewer-status').textContent='正在读取内容…';$('#page-prev').disabled=true;$('#page-next').disabled=true;$('#post-list').replaceChildren();try{const result=await viewerAPI('/api/posts',{...viewerQuery,job:viewerJob,...(pageCursors[pageIndex]?{cursor:pageCursors[pageIndex]}:{})});if(version!==listVersion)return;nextCursor=result.next;$('#post-list').innerHTML=result.items.map(p=>`<article class="post-card"><h3>${escape(p.screen_name||'未知作者')}</h3><p>${escape(p.created_at||'发布时间未知')} · 用户 ${escape(p.user_id||'—')}</p><p class="post-text">${escape(p.text||'（无正文）')}</p>${p.first_image!==null?`<button class="thumbnail" data-post="${escape(p.id)}" aria-label="查看微博图片"><img loading="lazy" src="${escape(imageURL(p.id,p.first_image,{thumb:'1'}))}" alt="微博图片缩略图"></button><p>共 ${p.image_count} 张已保存图片</p>`:'<p>暂无已保存图片</p>'}<button class="secondary" data-post="${escape(p.id)}">查看详情</button></article>`).join('');$('#viewer-status').textContent=result.items.length?`本页 ${result.items.length} 条 · 按发布时间从新到旧`:'暂无符合条件的微博';$('#page-label').textContent='第 '+(pageIndex+1)+' 页';$('#page-prev').disabled=pageIndex===0;$('#page-next').disabled=!nextCursor;}catch(e){if(version===listVersion){$('#viewer-status').textContent=e.message;$('#page-prev').disabled=pageIndex===0;}}}
function videoSection(post) {
  if (!post.has_video) return '';
  const url = '/api/video?' + new URLSearchParams({job: viewerJob, id: post.id});
  return `<section class="post-video"><h3>视频</h3><video controls preload="none" src="${escape(url)}"></video><a href="${escape(url + '&download=1')}" download>下载视频</a></section>`;
}
async function showPost(id){const version=++detailVersion;$('#post-detail').textContent='正在读取详情…';if(!$('#post-dialog').open)$('#post-dialog').showModal();try{const p=await viewerAPI('/api/post',{job:viewerJob,id});if(version!==detailVersion)return;gallery=p.images;galleryPost=p.id;$('#post-detail').innerHTML=`<h3>${escape(p.screen_name||'未知作者')}</h3><p>${escape(p.created_at||'')} · 用户 ${escape(p.user_id||'—')} · 微博 ${escape(p.id)}</p><div class="full-text">${escape(p.text||'（无正文）')}</div><p>赞 ${escape(p.attitudes_count??0)} · 评论 ${escape(p.comments_count??0)} · 转发 ${escape(p.reposts_count??0)}</p><dl>${[['来源',p.source],['位置',p.location],['话题',p.topics],['提及用户',p.at_users],['转发微博 ID',p.retweet_id],['认证',p.user_authentication],['会员类型',p.vip_type],['会员等级',p.vip_level]].filter(([,v])=>v!==null&&v!==undefined&&v!=='').map(([k,v])=>`<dt>${k}</dt><dd>${escape(v)}</dd>`).join('')}</dl><div class="gallery">${gallery.map((seq,index)=>`<button class="thumbnail" data-image-index="${index}" aria-label="放大第 ${index+1} 张图片"><img loading="lazy" src="${escape(imageURL(p.id,seq,{thumb:'1'}))}" alt="第 ${index+1} 张图片"></button>`).join('')}</div>${gallery.length?'':'<p>没有已保存图片，可能未开启下载或下载失败。</p>'}${videoSection(p)}`;}catch(e){if(version===detailVersion)$('#post-detail').textContent=e.message;}}
function showImage(index){galleryIndex=index;const img=$('#large-image');$('#image-status').textContent='正在加载原图…';img.src=imageURL(galleryPost,gallery[index]);$('#image-counter').textContent=`${index+1} / ${gallery.length}`;$('#image-download').href=imageURL(galleryPost,gallery[index],{download:'1'});$('#image-prev').disabled=index===0;$('#image-next').disabled=index===gallery.length-1;if(!$('#image-dialog').open)$('#image-dialog').showModal();}
$('#viewer-filter').onsubmit=e=>{e.preventDefault();resetViewer();};
$('#viewer-reset').onclick=()=>{$('#viewer-filter').reset();resetViewer();};
$('#viewer-close').onclick=()=>{listVersion++;$('#viewer').hidden=true;};
$('#page-next').onclick=()=>{if(nextCursor){pageCursors[++pageIndex]=nextCursor;loadPosts();}};
$('#page-prev').onclick=()=>{if(pageIndex>0){pageIndex--;loadPosts();}};
$('#detail-close').onclick=()=>{$('#post-dialog').close();detailVersion++;};
$('#post-dialog').addEventListener('cancel',()=>detailVersion++);
$('#image-close').onclick=()=>{$('#image-dialog').close();$('#large-image').removeAttribute('src');};
$('#image-prev').onclick=()=>{if(galleryIndex>0)showImage(galleryIndex-1);};
$('#image-next').onclick=()=>{if(galleryIndex<gallery.length-1)showImage(galleryIndex+1);};
$('#image-dialog').addEventListener('keydown',e=>{if(e.key==='ArrowLeft'&&galleryIndex>0)showImage(galleryIndex-1);if(e.key==='ArrowRight'&&galleryIndex<gallery.length-1)showImage(galleryIndex+1);});
$('#large-image').onload=()=>$('#image-status').textContent='';
$('#large-image').onerror=()=>{if($('#large-image').hasAttribute('src'))$('#image-status').textContent='图片读取失败，请重新打开或下载原图重试';};
document.addEventListener('click',e=>{const post=e.target.closest('[data-post]');if(post)showPost(post.dataset.post);const image=e.target.closest('[data-image-index]');if(image)showImage(Number(image.dataset.imageIndex));});
document.addEventListener('error',e=>{if(e.target.matches('img')&&e.target.id!=='large-image')e.target.alt='图片无法预览';},true);

$('#post-dialog').addEventListener('close', () => $('#post-detail video')?.pause());
