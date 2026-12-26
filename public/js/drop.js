/** Dropping a file anywhere on the page. The curtain says where it will go. */
export function bindDrop(curtain, onFile) {
  let depth = 0;
  const hasFile = (event) => [...(event.dataTransfer?.types || [])].includes('Files');
  const hide = () => {
    depth = 0;
    curtain.hidden = true;
  };
  window.addEventListener('dragenter', (event) => {
    if (!hasFile(event)) return;
    depth++;
    curtain.hidden = false;
  });
  window.addEventListener('dragleave', () => {
    if (--depth <= 0) hide();
  });
  window.addEventListener('dragover', (event) => {
    if (hasFile(event)) event.preventDefault();
  });
  window.addEventListener('drop', (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    hide();
    const [file] = event.dataTransfer.files;
    if (file) onFile(file);
  });
}
