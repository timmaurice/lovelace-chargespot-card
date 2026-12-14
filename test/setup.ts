if (typeof window !== 'undefined') {
  window.customCards = [];
}

// jsdom has <dialog> but not its methods; every browser Home Assistant supports has them.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
