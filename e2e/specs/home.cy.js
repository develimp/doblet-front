describe('Home Page', () => {
  beforeEach(() => {
    cy.viewport(1280, 900)
    cy.intercept('GET', '**/falla-years/current').as('getCurrentYear')
    cy.intercept('GET', '**/whoami').as('getWhoami')
    cy.login()
    cy.visit('/#/')
    cy.wait('@getCurrentYear')
    cy.wait('@getWhoami')
  })

  it('shows the current falla year and the main sections', () => {
    cy.contains('.page-section', 'Exercici faller').should('be.visible')
    cy.contains('.document-row', 'Exercici actual:')
      .should('be.visible')
      .and('contain.text', '2026 - 2027')
    cy.contains('button', 'Canviar exercici').should('be.visible')

    cy.contains('.text-h5', 'Documentació').should('be.visible')
    cy.get('.document-row').should('have.length', 4)
    ;[
      "Document d'adhesió a la falla",
      "Document d'autorització a menors",
      "Document d'adhesió de les parelles",
    ].forEach((text) => {
      cy.contains('.document-row', text).should('be.visible')
    })

    cy.contains('.text-h5', 'Accés ràpid').should('be.visible')
    cy.get('.quick-card').should('have.length', 10)
    ;[
      'Membres',
      'Pagaments',
      'Loteria',
      'Domiciliacions',
      'Categories',
      'Compres',
      'Vendes',
      'Proveïdors',
      'Clients',
      'Grafana',
    ].forEach((title) => {
      cy.contains('.quick-card', title).should('be.visible')
    })
    cy.contains('.q-btn-dropdown', 'Tony').should('be.visible')
  })

  it('navigates to a module from the quick access cards', () => {
    cy.intercept('GET', '**/members*').as('getMembers')

    cy.contains('.quick-card', 'Membres').click()
    cy.hash().should('eq', '#/member/basicData')
    cy.wait('@getMembers')
    cy.contains('.q-select', 'Membre').should('be.visible')
  })

  it('downloads the documentation PDFs without opening a real window', () => {
    ;[
      ['adherence', '/members/adherence-pdf', "Document d'adhesió a la falla"],
      ['authorization', '/members/authorization-pdf', "Document d'autorització a menors"],
      ['partner', '/members/partner-pdf', "Document d'adhesió de les parelles"],
    ].forEach(([name, endpoint]) => {
      cy.intercept('GET', `**${endpoint}`, {
        statusCode: 200,
        headers: { 'content-type': 'application/pdf' },
        body: '%PDF-1.4 test',
      }).as(`${name}Pdf`)
    })
    cy.window().then((win) => {
      cy.stub(win, 'open').as('windowOpen')
    })

    cy.contains('.document-row', "Document d'adhesió a la falla").find('button').click()
    cy.wait('@adherencePdf')
    cy.contains('.document-row', "Document d'autorització a menors").find('button').click()
    cy.wait('@authorizationPdf')
    cy.contains('.document-row', "Document d'adhesió de les parelles").find('button').click()
    cy.wait('@partnerPdf')

    cy.get('@windowOpen').then((open) => {
      expect(open).to.have.been.calledThrice
      open.getCalls().forEach((call) => {
        expect(call.args[0]).to.match(/^blob:/)
      })
    })
  })

  it('opens Grafana in a new window', () => {
    cy.window().then((win) => {
      cy.stub(win, 'open').as('windowOpen')
    })

    cy.contains('.quick-card', 'Grafana').click()

    cy.get('@windowOpen').then((open) => {
      expect(open).to.have.been.calledOnce
      expect(open.firstCall.args).to.deep.equal(['https://grafana.santspatrons.com', '_blank'])
    })
  })

  it('asks for confirmation before changing the falla year and can cancel', () => {
    cy.intercept('POST', '**/falla-years/change-year').as('changeYear')

    cy.contains('button', 'Canviar exercici').click()
    cy.contains('.q-dialog', 'Canviar exercici faller?').should('be.visible')
    cy.contains('.q-dialog', 'Aquesta acció crearà el nou exercici').should('be.visible')
    cy.contains('.q-dialog button', 'Cancel·lar').click()
    cy.get('.q-dialog').should('not.exist')
    cy.get('@changeYear.all').should('have.length', 0)
    cy.contains('.document-row', 'Exercici actual:').should('contain.text', '2026 - 2027')
  })

  it('logs out from the user menu', () => {
    cy.contains('.q-btn-dropdown', 'Tony').click()
    cy.contains('.q-menu .q-item', 'Tancar sessió').click()

    cy.hash().should('eq', '#/login')
    cy.contains('button', 'Iniciar sessió').should('be.visible')
    cy.window().then((win) => {
      expect(win.localStorage.getItem('token')).to.be.null
    })
  })
})
