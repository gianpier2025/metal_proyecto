class Store {
  constructor() {
    this.listeners = [];
    this.state = {
      currentUser: null,
    };
  }

  get() {
    return this.state;
  }

  set(partial) {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((fn) => fn(this.state));
  }

  subscribe(fn) {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  login(user) {
    this.set({ currentUser: user });
  }

  logout() {
    this.set({ currentUser: null });
  }

  isAuthenticated() {
    return this.state.currentUser !== null;
  }
}

export const store = new Store();
