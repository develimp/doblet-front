const apiUrl = Cypress.expose('apiUrl')

const fillInput = (label, value) => {
  cy.get(`input[aria-label="${label}"]`)
    .focus()
    .invoke('val', '')
    .trigger('input')
    .trigger('change')
    .should('have.value', '')
    .type(value)
    .should('have.value', value)
}

describe('Login and authentication', () => {
  it('redirects unauthenticated users to the login page', () => {
    cy.visit('/#/member/basicData', {
      onBeforeLoad(win) {
        win.localStorage.clear()
      },
    })

    cy.hash().should('eq', '#/login')
    cy.get('input[aria-label="Correu electrònic"]').should('be.visible')
    cy.get('input[aria-label="Contrasenya"]').should('be.visible')
    cy.contains('button', 'Iniciar sessió').should('be.visible')
  })

  it('removes an expired token and redirects to the login page', () => {
    const expiredToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa('{"exp":1}')}.signature`

    cy.visit('/#/member/basicData', {
      onBeforeLoad(win) {
        win.localStorage.setItem('token', expiredToken)
      },
    })

    cy.hash().should('eq', '#/login')
    cy.window().then((win) => {
      expect(win.localStorage.getItem('token')).to.be.null
    })
  })

  it('removes an invalid token and redirects to the login page', () => {
    cy.visit('/#/member/basicData', {
      onBeforeLoad(win) {
        win.localStorage.setItem('token', 'not-a-valid-token')
      },
    })

    cy.hash().should('eq', '#/login')
    cy.window().then((win) => {
      expect(win.localStorage.getItem('token')).to.be.null
    })
  })

  it('shows an alert and stays on login with invalid credentials', () => {
    cy.intercept('POST', '**/login').as('login')
    cy.visit('/#/login', {
      onBeforeLoad(win) {
        win.localStorage.clear()
      },
    })
    cy.window().then((win) => {
      cy.stub(win, 'alert').as('windowAlert')
    })

    fillInput('Correu electrònic', 'tonystark@santspatrons.com')
    fillInput('Contrasenya', 'wrong-password')
    cy.contains('button', 'Iniciar sessió').click()

    cy.wait('@login').its('response.statusCode').should('eq', 401)
    cy.get('@windowAlert').should('have.been.calledWith', 'Login incorrecto')
    cy.hash().should('eq', '#/login')
    cy.window().then((win) => {
      expect(win.localStorage.getItem('token')).to.be.null
    })
  })

  it('logs in with valid credentials and redirects to the home page', () => {
    cy.intercept('POST', '**/login').as('login')
    cy.intercept('GET', '**/falla-years/current').as('getCurrentYear')
    cy.intercept('GET', '**/whoami').as('getWhoami')
    cy.visit('/#/login', {
      onBeforeLoad(win) {
        win.localStorage.clear()
      },
    })

    cy.env(['userEmail', 'userPassword']).then((env) => {
      fillInput('Correu electrònic', env.userEmail)
      fillInput('Contrasenya', env.userPassword)
    })
    cy.contains('button', 'Iniciar sessió').click()

    cy.wait('@login').its('response.statusCode').should('eq', 200)
    cy.hash().should('eq', '#/')
    cy.window().then((win) => {
      expect(win.localStorage.getItem('token')).to.be.a('string').and.not.be.empty
    })
    cy.wait('@getCurrentYear')
    cy.wait('@getWhoami')
    cy.contains('.page-section', 'Exercici faller').should('be.visible')
    cy.contains('.q-btn-dropdown', 'Tony').should('be.visible')
  })

  it('redirects an authenticated user away from the login page', () => {
    cy.intercept('GET', '**/falla-years/current').as('getCurrentYear')
    cy.login()

    cy.visit('/#/login')

    cy.hash().should('eq', '#/')
    cy.contains('.page-section', 'Exercici faller').should('be.visible')
  })
})
